"""
HealthNode — Clinical Safety Agent
Analyzes authorized prescription histories for interactions, duplicates,
allergy conflicts, and medication safety risks.
"""

from __future__ import annotations

import logging
import re
import uuid
from enum import Enum
from typing import Literal, Optional

from pydantic import BaseModel, Field

from src.services.smart_ingestion import _llm_parse

logger = logging.getLogger(__name__)

FindingType = Literal[
    "drug_interaction",
    "duplicate_medication",
    "allergy_conflict",
    "safety_risk",
]
Severity = Literal["critical", "high", "moderate", "low", "info"]


class MedicationEntry(BaseModel):
    id: str
    name: str
    dose: str = ""
    status: str = "verified"
    provider: str = ""


class AllergyEntry(BaseModel):
    id: str
    allergen: str
    severity: str = ""
    status: str = "verified"


class ClinicalSafetyRequest(BaseModel):
    patient_id: str
    consent_id: Optional[str] = None
    authorization_label: str = "patient_self"
    medications: list[MedicationEntry] = Field(default_factory=list)
    allergies: list[AllergyEntry] = Field(default_factory=list)
    include_expired: bool = True


class SafetyFinding(BaseModel):
    id: str
    type: FindingType
    severity: Severity
    title: str
    detail: str
    medications_involved: list[str] = Field(default_factory=list)
    recommendation: str = ""


class ClinicalSafetyResult(BaseModel):
    findings: list[SafetyFinding] = Field(default_factory=list)
    risk_level: Literal["none", "low", "moderate", "high", "critical"] = "none"
    medication_count: int = 0
    allergy_count: int = 0
    used_ai: bool = False
    summary: str = ""


class _AiSafetyOverlay(BaseModel):
    additional_findings: list[SafetyFinding] = Field(default_factory=list)
    summary_note: str = ""


SAFETY_AI_PROMPT = """You are a clinical medication safety pharmacist assistant for HealthNode.
Given a patient's authorized medication list and documented allergies, identify any additional
safety concerns not already covered by rule-based checks.

Focus on: drug-drug interactions, duplicate therapy, allergy cross-reactivity, dosing concerns,
and polypharmacy risks. Only flag issues with reasonable clinical basis — do not invent allergies.

Respond ONLY with JSON: { "additional_findings": [...], "summary_note": "..." }
Each finding: id (uuid string), type (drug_interaction|duplicate_medication|allergy_conflict|safety_risk),
severity (critical|high|moderate|low|info), title, detail, medications_involved (array), recommendation."""


# Known interaction pairs (normalized drug stems → finding)
INTERACTION_RULES: list[tuple[list[str], list[str], Severity, str, str]] = [
    (
        ["atorvastatin", "simvastatin", "rosuvastatin", "pravastatin"],
        ["azithromycin", "clarithromycin", "erythromycin"],
        "high",
        "Statin + macrolide interaction",
        "Macrolide antibiotics can raise statin levels and increase myopathy/rhabdomyolysis risk. "
        "Consider temporarily holding the statin or choosing an alternative antibiotic.",
    ),
    (
        ["warfarin"],
        ["aspirin", "ibuprofen", "naproxen", "diclofenac", "celecoxib"],
        "high",
        "Anticoagulant + NSAID bleeding risk",
        "Combined use significantly increases GI bleeding risk. Avoid routine co-prescription.",
    ),
    (
        ["metformin"],
        ["contrast", "iodinated"],
        "moderate",
        "Metformin + iodinated contrast",
        "Hold metformin around iodinated contrast procedures per institutional protocol to reduce lactic acidosis risk.",
    ),
    (
        ["amlodipine"],
        ["simvastatin"],
        "moderate",
        "Amlodipine elevates simvastatin exposure",
        "Limit simvastatin dose to 20 mg daily when combined with amlodipine.",
    ),
    (
        ["lisinopril", "enalapril", "ramipril", "captopril"],
        ["spironolactone", "eplerenone", "amiloride", "triamterene"],
        "moderate",
        "ACE inhibitor + potassium-sparing diuretic",
        "Monitor serum potassium — hyperkalemia risk when combined.",
    ),
]

ALLERGY_DRUG_MAP: dict[str, list[str]] = {
    "penicillin": [
        "penicillin",
        "amoxicillin",
        "ampicillin",
        "amox/clav",
        "augmentin",
        "piperacillin",
        "nafcillin",
        "oxacillin",
    ],
    "ibuprofen": ["ibuprofen", "naproxen", "ketorolac", "diclofenac", "celecoxib", "nsaid"],
    "aspirin": ["aspirin", "salicylate"],
    "sulfa": ["sulfamethoxazole", "trimethoprim", "bactrim", "sulfasalazine"],
    "latex": [],  # not a drug cross-match
    "shellfish": [],  # food allergy — informational only for IV contrast in some protocols
}


def _normalize_drug(name: str) -> str:
    base = re.sub(r"\s+\d.*$", "", name.strip().lower())
    base = re.sub(r"[^a-z0-9/+-]", "", base)
    return base.split("/")[0] if base else name.lower()


def _extract_drug_stems(med: MedicationEntry) -> set[str]:
    stems: set[str] = set()
    raw = f"{med.name} {med.dose}".lower()
    for token in re.split(r"[\s,;/]+", raw):
        token = re.sub(r"[^a-z0-9]", "", token)
        if len(token) >= 4:
            stems.add(token)
    stems.add(_normalize_drug(med.name))
    return stems


def _active_meds(meds: list[MedicationEntry], include_expired: bool) -> list[MedicationEntry]:
    if include_expired:
        return meds
    return [m for m in meds if m.status not in ("expired", "revoked")]


def _severity_rank(sev: Severity) -> int:
    return {"critical": 4, "high": 3, "moderate": 2, "low": 1, "info": 0}.get(sev, 0)


def _aggregate_risk(findings: list[SafetyFinding]) -> Literal["none", "low", "moderate", "high", "critical"]:
    if not findings:
        return "none"
    top = max(_severity_rank(f.severity) for f in findings)
    return {4: "critical", 3: "high", 2: "moderate", 1: "low"}.get(top, "info")  # type: ignore[return-value]


def _rule_duplicates(meds: list[MedicationEntry]) -> list[SafetyFinding]:
    findings: list[SafetyFinding] = []
    by_stem: dict[str, list[MedicationEntry]] = {}
    for med in meds:
        stem = _normalize_drug(med.name)
        if not stem:
            continue
        by_stem.setdefault(stem, []).append(med)

    for stem, group in by_stem.items():
        if len(group) < 2:
            continue
        labels = [m.name for m in group]
        findings.append(
            SafetyFinding(
                id=str(uuid.uuid4()),
                type="duplicate_medication",
                severity="moderate",
                title=f"Duplicate therapy: {group[0].name}",
                detail=f"The same medication appears {len(group)} times in the authorized history: {', '.join(labels)}.",
                medications_involved=labels,
                recommendation="Confirm whether duplicate entries represent separate prescriptions or a charting error.",
            )
        )
    return findings


def _rule_interactions(meds: list[MedicationEntry]) -> list[SafetyFinding]:
    findings: list[SafetyFinding] = []
    all_stems: list[tuple[MedicationEntry, set[str]]] = [(m, _extract_drug_stems(m)) for m in meds]

    for group_a, group_b, severity, title, recommendation in INTERACTION_RULES:
        matched_a: list[str] = []
        matched_b: list[str] = []
        for med, stems in all_stems:
            if any(g in stems or any(g in s for s in stems) for g in group_a):
                matched_a.append(med.name)
            if any(g in stems or any(g in s for s in stems) for g in group_b):
                matched_b.append(med.name)
        if matched_a and matched_b:
            findings.append(
                SafetyFinding(
                    id=str(uuid.uuid4()),
                    type="drug_interaction",
                    severity=severity,
                    title=title,
                    detail=f"Potential interaction between {', '.join(matched_a)} and {', '.join(matched_b)}.",
                    medications_involved=list(dict.fromkeys(matched_a + matched_b)),
                    recommendation=recommendation,
                )
            )
    return findings


def _rule_allergy_conflicts(
    meds: list[MedicationEntry], allergies: list[AllergyEntry]
) -> list[SafetyFinding]:
    findings: list[SafetyFinding] = []
    active_allergies = [a for a in allergies if a.status not in ("expired", "revoked")]

    for allergy in active_allergies:
        allergen_key = _normalize_drug(allergy.allergen)
        cross_drugs = ALLERGY_DRUG_MAP.get(allergen_key, [allergen_key])
        if not cross_drugs and allergen_key not in ALLERGY_DRUG_MAP:
            cross_drugs = [allergen_key]

        for med in meds:
            med_stems = _extract_drug_stems(med)
            for cross in cross_drugs:
                if cross in med_stems or any(cross in s for s in med_stems):
                    sev: Severity = "critical" if "severe" in allergy.severity.lower() or "anaphyl" in allergy.severity.lower() else "high"
                    findings.append(
                        SafetyFinding(
                            id=str(uuid.uuid4()),
                            type="allergy_conflict",
                            severity=sev,
                            title=f"Allergy conflict: {med.name} vs {allergy.allergen}",
                            detail=(
                                f"Documented {allergy.allergen} allergy ({allergy.severity or 'unspecified severity'}) "
                                f"may contraindicate {med.name}."
                            ),
                            medications_involved=[med.name],
                            recommendation="Do not dispense or administer without clinician review and documented override.",
                        )
                    )
    return findings


def _rule_safety_risks(meds: list[MedicationEntry]) -> list[SafetyFinding]:
    findings: list[SafetyFinding] = []
    active = _active_meds(meds, include_expired=False)

    if len(active) >= 5:
        findings.append(
            SafetyFinding(
                id=str(uuid.uuid4()),
                type="safety_risk",
                severity="moderate",
                title="Polypharmacy review recommended",
                detail=f"{len(active)} active medications detected — elevated interaction and adherence risk.",
                medications_involved=[m.name for m in active],
                recommendation="Schedule a medication reconciliation with the primary clinician or pharmacist.",
            )
        )

    expired_active = [m for m in meds if m.status == "expired"]
    if expired_active:
        findings.append(
            SafetyFinding(
                id=str(uuid.uuid4()),
                type="safety_risk",
                severity="low",
                title="Expired prescriptions in history",
                detail=f"{len(expired_active)} expired prescription(s) remain in the authorized history.",
                medications_involved=[m.name for m in expired_active],
                recommendation="Exclude expired courses from active dispensing decisions.",
            )
        )

    antihypertensives = [
        m for m in active if any(x in _extract_drug_stems(m) for x in ("amlodipine", "lisinopril", "losartan", "metoprolol", "hydrochlorothiazide"))
    ]
    if len(antihypertensives) >= 2:
        findings.append(
            SafetyFinding(
                id=str(uuid.uuid4()),
                type="safety_risk",
                severity="info",
                title="Multiple antihypertensive agents",
                detail="More than one blood-pressure medication is on the active list.",
                medications_involved=[m.name for m in antihypertensives],
                recommendation="Verify intentional combination therapy and monitor BP.",
            )
        )

    return findings


def _dedupe_findings(findings: list[SafetyFinding]) -> list[SafetyFinding]:
    seen: set[tuple[str, str]] = set()
    out: list[SafetyFinding] = []
    for f in findings:
        key = (f.type, f.title.lower())
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return sorted(out, key=lambda x: _severity_rank(x.severity), reverse=True)


def _build_summary(findings: list[SafetyFinding], med_count: int, allergy_count: int) -> str:
    if not findings:
        return (
            f"Analyzed {med_count} medication(s) and {allergy_count} documented allergie(s). "
            "No drug interactions, duplicates, or allergy conflicts detected."
        )
    critical = sum(1 for f in findings if f.severity in ("critical", "high"))
    return (
        f"Analyzed {med_count} medication(s) and {allergy_count} allergie(s). "
        f"Found {len(findings)} finding(s), including {critical} high-priority item(s)."
    )


async def analyze_clinical_safety(body: ClinicalSafetyRequest) -> ClinicalSafetyResult:
    meds_for_rules = body.medications if body.include_expired else _active_meds(body.medications, False)
    allergies = [a for a in body.allergies if a.status not in ("expired", "revoked")]

    findings: list[SafetyFinding] = []
    findings.extend(_rule_duplicates(_active_meds(body.medications, body.include_expired)))
    findings.extend(_rule_interactions(meds_for_rules))
    findings.extend(_rule_allergy_conflicts(_active_meds(body.medications, body.include_expired), body.allergies))
    findings.extend(_rule_safety_risks(body.medications))
    findings = _dedupe_findings(findings)

    used_ai = False
    ai_note = ""
    active_count = len(_active_meds(body.medications, False))
    if meds_for_rules or allergies:
        context = {
            "medications": [m.model_dump() for m in meds_for_rules],
            "allergies": [a.model_dump() for a in allergies],
            "existing_findings": [f.title for f in findings],
        }
        ai = await _llm_parse(
            SAFETY_AI_PROMPT,
            f"Authorized history ({body.authorization_label}):\n{context}",
            _AiSafetyOverlay,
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
    summary = _build_summary(findings, active_count, len(allergies))
    if ai_note:
        summary = f"{summary} {ai_note}"

    return ClinicalSafetyResult(
        findings=findings,
        risk_level=risk,
        medication_count=active_count,
        allergy_count=len(allergies),
        used_ai=used_ai,
        summary=summary,
    )
