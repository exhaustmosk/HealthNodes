"""
HealthNode — Fraud & Prescription Pattern Detection
Privacy-preserving analytics over structured vault metadata (drug names,
dates, providers, insurance fields) — never raw document bodies.

Detects doctor shopping, refill velocity anomalies, duplicate Rx across
providers, controlled-substance patterns, and insurance inconsistencies.
"""

from __future__ import annotations

import logging
import re
import uuid
from datetime import date, datetime, timedelta
from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, Field

from src.services.smart_ingestion import _llm_parse

logger = logging.getLogger(__name__)

Severity = Literal["critical", "high", "moderate", "low", "info"]
FraudFindingType = Literal[
    "doctor_shopping",
    "duplicate_rx",
    "refill_anomaly",
    "controlled_substance_risk",
    "provider_anomaly",
    "insurance_mismatch",
    "pattern_anomaly",
]


class PrescriptionEntry(BaseModel):
    id: str
    name: str
    dose: str = ""
    provider: str = ""
    record_date: str = ""
    status: str = "verified"
    tags: list[str] = Field(default_factory=list)
    summary: str = ""


class InsuranceEntry(BaseModel):
    id: str
    title: str
    subtitle: str = ""
    provider: str = ""
    record_date: str = ""
    status: str = "verified"
    tags: list[str] = Field(default_factory=list)
    summary: str = ""


class TimelineEntry(BaseModel):
    id: str
    title: str
    subtitle: str = ""
    provider: str = ""
    record_date: str = ""
    status: str = "verified"
    tags: list[str] = Field(default_factory=list)
    summary: str = ""


class FraudDetectionRequest(BaseModel):
    patient_id: str
    consent_id: Optional[str] = None
    authorization_label: str = "patient_self"
    prescriptions: list[PrescriptionEntry] = Field(default_factory=list)
    insurance_records: list[InsuranceEntry] = Field(default_factory=list)
    timeline_events: list[TimelineEntry] = Field(default_factory=list)


class FraudFinding(BaseModel):
    id: str
    type: FraudFindingType
    severity: Severity
    title: str
    detail: str
    records_involved: list[str] = Field(default_factory=list)
    recommendation: str = ""


class FraudDetectionResult(BaseModel):
    findings: list[FraudFinding] = Field(default_factory=list)
    risk_level: Literal["none", "low", "moderate", "high", "critical"] = "none"
    prescription_count: int = 0
    insurance_count: int = 0
    used_ai: bool = False
    summary: str = ""


class _AiFraudOverlay(BaseModel):
    additional_findings: list[FraudFinding] = Field(default_factory=list)
    summary_note: str = ""


FRAUD_AI_PROMPT = """You are a healthcare fraud and abuse pattern analyst for HealthNode.
Given structured prescription, insurance, and timeline metadata (NOT full medical records),
identify suspicious patterns not already flagged by rule-based checks.

Focus on: doctor shopping, early refills, duplicate therapy across providers, controlled
substance sourcing, insurance claim inconsistencies, and unusual utilization clusters.
Only flag patterns with reasonable basis — do not invent records.

Respond ONLY with JSON: { "additional_findings": [...], "summary_note": "..." }
Each finding: id (uuid string), type (doctor_shopping|duplicate_rx|refill_anomaly|
controlled_substance_risk|provider_anomaly|insurance_mismatch|pattern_anomaly),
severity (critical|high|moderate|low|info), title, detail, records_involved (array of
record titles), recommendation."""


CONTROLLED_STEMS = {
    "oxycodone",
    "hydrocodone",
    "morphine",
    "fentanyl",
    "tramadol",
    "codeine",
    "alprazolam",
    "lorazepam",
    "diazepam",
    "clonazepam",
    "amphetamine",
    "methylphenidate",
    "adderall",
    "xanax",
    "percocet",
    "vicodin",
    "oxycontin",
}

HIGH_COST_STEMS = {
    "humira",
    "enbrel",
    "stelara",
    "keytruda",
    "opdivo",
    "eliquis",
    "xarelto",
    "ozempic",
    "wegovy",
    "mounjaro",
}


def _normalize_drug(name: str) -> str:
    base = re.sub(r"\s+\d.*$", "", name.strip().lower())
    base = re.sub(r"[^a-z0-9/+-]", "", base)
    return base.split("/")[0] if base else name.lower()


def _parse_date(raw: str) -> Optional[date]:
    if not raw or not raw.strip():
        return None
    text = raw.strip()[:10]
    for fmt in ("%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _severity_rank(sev: Severity) -> int:
    return {"critical": 4, "high": 3, "moderate": 2, "low": 1, "info": 0}.get(sev, 0)


def _aggregate_risk(findings: list[FraudFinding]) -> Literal["none", "low", "moderate", "high", "critical"]:
    if not findings:
        return "none"
    top = max(_severity_rank(f.severity) for f in findings)
    return {4: "critical", 3: "high", 2: "moderate", 1: "low"}.get(top, "info")  # type: ignore[return-value]


def _active_rx(meds: list[PrescriptionEntry]) -> list[PrescriptionEntry]:
    return [m for m in meds if m.status not in ("expired", "revoked")]


def _normalize_provider(provider: str) -> str:
    return re.sub(r"\s+", " ", provider.strip().lower())


def _provider_tokens(provider: str) -> set[str]:
    tokens = set()
    for part in re.split(r"[\s,;/]+", provider.lower()):
        part = re.sub(r"[^a-z0-9]", "", part)
        if len(part) >= 4:
            tokens.add(part)
    return tokens


def _is_controlled(med: PrescriptionEntry) -> bool:
    blob = f"{med.name} {med.dose} {med.summary} {' '.join(med.tags)}".lower()
    return any(stem in blob for stem in CONTROLLED_STEMS)


def _dedupe_findings(findings: list[FraudFinding]) -> list[FraudFinding]:
    seen: set[tuple[str, str]] = set()
    out: list[FraudFinding] = []
    for f in findings:
        key = (f.type, f.title.lower())
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return sorted(out, key=lambda x: _severity_rank(x.severity), reverse=True)


def _rule_doctor_shopping(meds: list[PrescriptionEntry]) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    active = _active_rx(meds)
    if len(active) < 2:
        return findings

    cutoff = date.today() - timedelta(days=90)
    recent = [m for m in active if (_parse_date(m.record_date) or date.today()) >= cutoff]

    providers = {
        _normalize_provider(m.provider)
        for m in recent
        if m.provider.strip()
    }
    if len(providers) >= 3:
        labels = [m.name for m in recent if m.provider.strip()]
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="doctor_shopping",
                severity="high" if len(providers) >= 4 else "moderate",
                title=f"Multiple prescribers ({len(providers)}) in 90-day window",
                detail=(
                    f"{len(providers)} distinct prescribing sources detected across "
                    f"{len(recent)} recent prescription(s). This may indicate doctor shopping."
                ),
                records_involved=labels[:8],
                recommendation=(
                    "Verify patient identity and reconcile prescriptions with the primary "
                    "care physician before dispensing."
                ),
            )
        )

    by_stem: dict[str, list[PrescriptionEntry]] = {}
    for med in recent:
        stem = _normalize_drug(med.name)
        if not stem:
            continue
        by_stem.setdefault(stem, []).append(med)

    for stem, group in by_stem.items():
        provs = {_normalize_provider(m.provider) for m in group if m.provider.strip()}
        if len(provs) < 2:
            continue
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="doctor_shopping",
                severity="high",
                title=f"Same medication from multiple prescribers: {group[0].name}",
                detail=(
                    f"{group[0].name} appears under {len(provs)} different prescriber(s) "
                    f"within 90 days: {', '.join(sorted(m.provider for m in group if m.provider))}."
                ),
                records_involved=[m.name for m in group],
                recommendation="Confirm legitimate specialist referrals vs. duplicate sourcing.",
            )
        )
    return findings


def _rule_refill_velocity(meds: list[PrescriptionEntry]) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    by_stem: dict[str, list[tuple[PrescriptionEntry, date]]] = {}

    for med in meds:
        stem = _normalize_drug(med.name)
        d = _parse_date(med.record_date)
        if not stem or not d:
            continue
        by_stem.setdefault(stem, []).append((med, d))

    for stem, dated in by_stem.items():
        if len(dated) < 2:
            continue
        dated.sort(key=lambda x: x[1])
        for i in range(1, len(dated)):
            prev_med, prev_date = dated[i - 1]
            cur_med, cur_date = dated[i]
            gap = (cur_date - prev_date).days
            if gap <= 0:
                continue
            if gap < 25:
                sev: Severity = "critical" if gap < 14 else "high"
                findings.append(
                    FraudFinding(
                        id=str(uuid.uuid4()),
                        type="refill_anomaly",
                        severity=sev,
                        title=f"Early refill pattern: {cur_med.name}",
                        detail=(
                            f"Two prescriptions for {cur_med.name} are only {gap} day(s) apart "
                            f"({prev_date.isoformat()} → {cur_date.isoformat()}). "
                            "Typical 30-day supply would not allow this interval."
                        ),
                        records_involved=[prev_med.name, cur_med.name],
                        recommendation=(
                            "Check PDMP/state registry and verify days-supply before refill."
                        ),
                    )
                )
            elif gap < 45 and _is_controlled(cur_med):
                findings.append(
                    FraudFinding(
                        id=str(uuid.uuid4()),
                        type="refill_anomaly",
                        severity="high",
                        title=f"Accelerated controlled-substance refill: {cur_med.name}",
                        detail=(
                            f"Controlled medication refilled {gap} days after prior Rx — "
                            "outside typical monitoring intervals."
                        ),
                        records_involved=[prev_med.name, cur_med.name],
                        recommendation="Mandatory PDMP review and prescriber callback for controlled Rx.",
                    )
                )
    return findings


def _rule_duplicate_rx_fraud(meds: list[PrescriptionEntry]) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    active = _active_rx(meds)
    by_stem: dict[str, list[PrescriptionEntry]] = {}
    for med in active:
        stem = _normalize_drug(med.name)
        if stem:
            by_stem.setdefault(stem, []).append(med)

    for stem, group in by_stem.items():
        if len(group) < 2:
            continue
        providers = [_normalize_provider(m.provider) for m in group if m.provider.strip()]
        unique_providers = set(providers)
        if len(unique_providers) >= 2 and len(group) >= 2:
            findings.append(
                FraudFinding(
                    id=str(uuid.uuid4()),
                    type="duplicate_rx",
                    severity="moderate",
                    title=f"Concurrent duplicate Rx: {group[0].name}",
                    detail=(
                        f"{len(group)} active prescription(s) for {group[0].name} from "
                        f"{len(unique_providers)} provider(s) — possible duplicate therapy or billing."
                    ),
                    records_involved=[m.name for m in group],
                    recommendation="Reconcile active prescriptions; deny duplicate fills at pharmacy.",
                )
            )
    return findings


def _rule_controlled_substance(meds: list[PrescriptionEntry]) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    controlled = [m for m in _active_rx(meds) if _is_controlled(m)]
    if not controlled:
        return findings

    providers = {_normalize_provider(m.provider) for m in controlled if m.provider.strip()}
    if len(controlled) >= 2 and len(providers) >= 2:
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="controlled_substance_risk",
                severity="critical",
                title="Controlled substances from multiple sources",
                detail=(
                    f"{len(controlled)} active controlled-substance Rx from "
                    f"{len(providers)} prescriber(s): "
                    f"{', '.join(m.name for m in controlled[:5])}."
                ),
                records_involved=[m.name for m in controlled],
                recommendation=(
                    "Immediate PDMP check. Do not dispense without prescriber verification "
                    "and documented medical necessity."
                ),
            )
        )
    elif len(controlled) >= 3:
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="controlled_substance_risk",
                severity="high",
                title="Poly-controlled-substance utilization",
                detail=(
                    f"{len(controlled)} concurrent controlled medications on file — "
                    "elevated diversion and misuse risk."
                ),
                records_involved=[m.name for m in controlled],
                recommendation="Pharmacy should run comprehensive PDMP and alert prescriber.",
            )
        )
    return findings


def _rule_provider_anomaly(meds: list[PrescriptionEntry]) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    active = _active_rx(meds)
    missing = [m for m in active if not m.provider.strip()]
    if len(missing) >= 2:
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="provider_anomaly",
                severity="moderate",
                title="Prescriptions missing prescriber attribution",
                detail=(
                    f"{len(missing)} active prescription(s) lack a documented prescriber — "
                    "complicates audit trail and fraud review."
                ),
                records_involved=[m.name for m in missing],
                recommendation="Require prescriber NPI/name before dispensing or claims submission.",
            )
        )

    if len(active) >= 2:
        token_sets = [_provider_tokens(m.provider) for m in active if m.provider.strip()]
        if len(token_sets) >= 2:
            overlap = set.intersection(*token_sets) if token_sets else set()
            if not overlap and len(token_sets) >= 3:
                findings.append(
                    FraudFinding(
                        id=str(uuid.uuid4()),
                        type="provider_anomaly",
                        severity="low",
                        title="Dispersed care network without shared facility",
                        detail=(
                            "Prescriptions originate from geographically or organizationally "
                            "distinct providers with no common facility identifier."
                        ),
                        records_involved=[m.name for m in active if m.provider.strip()][:6],
                        recommendation="Confirm care coordination; flag for utilization review if pattern persists.",
                    )
                )
    return findings


def _rule_insurance_mismatch(
    meds: list[PrescriptionEntry],
    insurance: list[InsuranceEntry],
) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    active_ins = [i for i in insurance if i.status not in ("expired", "revoked")]

    if len(active_ins) >= 2:
        carriers = {_normalize_provider(i.provider or i.title) for i in active_ins}
        if len(carriers) >= 2:
            findings.append(
                FraudFinding(
                    id=str(uuid.uuid4()),
                    type="insurance_mismatch",
                    severity="moderate",
                    title="Multiple concurrent insurance policies",
                    detail=(
                        f"{len(active_ins)} active insurance document(s) from "
                        f"{len(carriers)} carrier(s) — verify coordination of benefits."
                    ),
                    records_involved=[i.title for i in active_ins],
                    recommendation="Confirm primary vs. secondary coverage before claim submission.",
                )
            )

    policy_numbers: dict[str, list[InsuranceEntry]] = {}
    for ins in active_ins:
        blob = f"{ins.subtitle} {ins.summary} {ins.title}".lower()
        match = re.search(r"(?:policy|member|id|#)\s*[:\s]*([A-Z0-9-]{6,})", blob, re.I)
        if match:
            policy_numbers.setdefault(match.group(1).upper(), []).append(ins)

    for num, group in policy_numbers.items():
        if len(group) >= 2:
            carriers = {i.provider or i.title for i in group}
            if len(set(carriers)) >= 2:
                findings.append(
                    FraudFinding(
                        id=str(uuid.uuid4()),
                        type="insurance_mismatch",
                        severity="high",
                        title=f"Policy number reused across carriers: {num[:8]}…",
                        detail=(
                            "The same policy/member identifier appears under different "
                            "insurance carriers — possible identity or billing anomaly."
                        ),
                        records_involved=[i.title for i in group],
                        recommendation="Verify member eligibility with payer before processing claims.",
                    )
                )

    high_cost = [m for m in _active_rx(meds) if any(s in _normalize_drug(m.name) for s in HIGH_COST_STEMS)]
    for med in high_cost:
        has_auth = any(
            "prior auth" in f"{i.summary} {i.subtitle} {' '.join(i.tags)}".lower()
            or "pre-auth" in f"{i.summary} {i.subtitle}".lower()
            for i in active_ins
        )
        if active_ins and not has_auth:
            findings.append(
                FraudFinding(
                    id=str(uuid.uuid4()),
                    type="insurance_mismatch",
                    severity="moderate",
                    title=f"High-cost Rx without documented prior authorization: {med.name}",
                    detail=(
                        f"{med.name} typically requires payer prior authorization, "
                        "but no pre-auth record found in scoped insurance documents."
                    ),
                    records_involved=[med.name] + [i.title for i in active_ins[:2]],
                    recommendation="Obtain prior authorization confirmation before specialty fill.",
                )
            )
    return findings


def _rule_pattern_anomaly(
    meds: list[PrescriptionEntry],
    timeline: list[TimelineEntry],
) -> list[FraudFinding]:
    findings: list[FraudFinding] = []
    active = _active_rx(meds)

    pharmacy_keywords = ("pharmacy", "dispense", "refill", "verification", "pickup", "script")
    recent_events: list[tuple[TimelineEntry, date]] = []
    cutoff = date.today() - timedelta(days=14)
    for ev in timeline:
        d = _parse_date(ev.record_date)
        if not d or d < cutoff:
            continue
        blob = f"{ev.title} {ev.subtitle} {ev.summary}".lower()
        if any(k in blob for k in pharmacy_keywords):
            recent_events.append((ev, d))

    if len(recent_events) >= 3:
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="pattern_anomaly",
                severity="moderate",
                title="Clustered pharmacy activity in 14-day window",
                detail=(
                    f"{len(recent_events)} pharmacy-related timeline events in the last "
                    "two weeks — unusual utilization velocity."
                ),
                records_involved=[ev.title for ev, _ in recent_events[:6]],
                recommendation="Review for duplicate fills, early refills, or third-party pickup patterns.",
            )
        )

    expired = [m for m in meds if m.status == "expired"]
    active_stems = {_normalize_drug(m.name) for m in active}
    suspicious_renewals = [
        m for m in expired
        if _normalize_drug(m.name) in active_stems
        and m.provider.strip()
        and any(
            _normalize_provider(m.provider) != _normalize_provider(a.provider)
            for a in active
            if _normalize_drug(a.name) == _normalize_drug(m.name) and a.provider.strip()
        )
    ]
    if suspicious_renewals:
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="pattern_anomaly",
                severity="low",
                title="Renewed Rx from different prescriber after expiry",
                detail=(
                    f"{len(suspicious_renewals)} medication(s) were renewed by a different "
                    "provider after the prior prescription expired."
                ),
                records_involved=[m.name for m in suspicious_renewals],
                recommendation="Confirm legitimate care transfer vs. prescriber hopping.",
            )
        )

    large_qty = [
        m for m in active
        if re.search(r"\b(90[- ]?day|quantity\s*\d{3,}|#?\s*\d{2,3}\s*(tab|cap|pill))", f"{m.dose} {m.summary}", re.I)
    ]
    if large_qty:
        findings.append(
            FraudFinding(
                id=str(uuid.uuid4()),
                type="pattern_anomaly",
                severity="info",
                title="Large quantity supply prescriptions",
                detail=(
                    f"{len(large_qty)} Rx with extended supply or high tablet counts — "
                    "review for appropriate days-supply limits."
                ),
                records_involved=[m.name for m in large_qty],
                recommendation="Verify quantity and days-supply against payer and state regulations.",
            )
        )

    return findings


def _build_summary(
    findings: list[FraudFinding],
    rx_count: int,
    ins_count: int,
) -> str:
    if not findings:
        return (
            f"Analyzed {rx_count} prescription(s) and {ins_count} insurance record(s). "
            "No suspicious prescription or insurance patterns detected."
        )
    critical = sum(1 for f in findings if f.severity in ("critical", "high"))
    return (
        f"Privacy-preserving scan of {rx_count} Rx and {ins_count} insurance record(s). "
        f"Found {len(findings)} pattern flag(s), including {critical} high-priority item(s)."
    )


async def analyze_fraud_patterns(body: FraudDetectionRequest) -> FraudDetectionResult:
    meds = body.prescriptions
    insurance = body.insurance_records
    timeline = body.timeline_events
    active = _active_rx(meds)

    findings: list[FraudFinding] = []
    findings.extend(_rule_doctor_shopping(meds))
    findings.extend(_rule_refill_velocity(meds))
    findings.extend(_rule_duplicate_rx_fraud(meds))
    findings.extend(_rule_controlled_substance(meds))
    findings.extend(_rule_provider_anomaly(meds))
    findings.extend(_rule_insurance_mismatch(meds, insurance))
    findings.extend(_rule_pattern_anomaly(meds, timeline))
    findings = _dedupe_findings(findings)

    used_ai = False
    ai_note = ""
    if meds or insurance or timeline:
        context = {
            "prescriptions": [m.model_dump() for m in active[:20]],
            "insurance": [i.model_dump() for i in insurance[:10]],
            "timeline": [t.model_dump() for t in timeline[:15]],
            "existing_findings": [f.title for f in findings],
        }
        ai = await _llm_parse(
            FRAUD_AI_PROMPT,
            f"Authorized scope ({body.authorization_label}):\n{context}",
            _AiFraudOverlay,
        )
        if ai and ai.additional_findings:
            used_ai = True
            ai_note = ai.summary_note or ""
            for extra in ai.additional_findings:
                if not extra.id:
                    extra.id = str(uuid.uuid4())
                findings.append(extra)
            findings = _dedupe_findings(findings)

    risk = _aggregate_risk(findings)
    summary = _build_summary(findings, len(active), len(insurance))
    if ai_note:
        summary = f"{summary} {ai_note}"

    return FraudDetectionResult(
        findings=findings,
        risk_level=risk,
        prescription_count=len(active),
        insurance_count=len([i for i in insurance if i.status not in ("expired", "revoked")]),
        used_ai=used_ai,
        summary=summary,
    )
