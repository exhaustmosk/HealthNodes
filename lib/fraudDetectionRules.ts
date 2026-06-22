/**
 * Offline fraud & prescription pattern rules — mirrors backend heuristics when
 * the Python API is unreachable. Privacy-preserving: operates on structured
 * metadata only (names, dates, providers).
 */

import type { FraudFinding, FraudRiskLevel } from "@/lib/models";

export type PrescriptionInput = {
  id: string;
  name: string;
  dose: string;
  provider: string;
  recordDate: string;
  status: string;
  tags: string[];
  summary: string;
};

export type InsuranceInput = {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  recordDate: string;
  status: string;
  tags: string[];
  summary: string;
};

export type TimelineInput = {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  recordDate: string;
  status: string;
  tags: string[];
  summary: string;
};

const CONTROLLED = [
  "oxycodone",
  "hydrocodone",
  "morphine",
  "fentanyl",
  "alprazolam",
  "lorazepam",
  "tramadol",
  "adderall",
  "methylphenidate",
];

function normalizeDrug(name: string): string {
  return name.replace(/\s+\d.*$/i, "").trim().toLowerCase().replace(/[^a-z0-9/+-]/g, "");
}

function normalizeProvider(p: string): string {
  return p.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseDate(raw: string): Date | null {
  if (!raw?.trim()) return null;
  const d = new Date(raw.slice(0, 10));
  return Number.isNaN(d.getTime()) ? null : d;
}

function daysBetween(a: Date, b: Date): number {
  return Math.round(Math.abs(b.getTime() - a.getTime()) / (1000 * 60 * 60 * 24));
}

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function severityRank(sev: FraudFinding["severity"]): number {
  return { critical: 4, high: 3, moderate: 2, low: 1, info: 0 }[sev];
}

function aggregateRisk(findings: FraudFinding[]): FraudRiskLevel {
  if (findings.length === 0) return "none";
  const top = Math.max(...findings.map((f) => severityRank(f.severity)));
  if (top >= 4) return "critical";
  if (top >= 3) return "high";
  if (top >= 2) return "moderate";
  if (top >= 1) return "low";
  return "none";
}

function isControlled(med: PrescriptionInput): boolean {
  const blob = `${med.name} ${med.dose} ${med.summary}`.toLowerCase();
  return CONTROLLED.some((c) => blob.includes(c));
}

export function runLocalFraudDetectionRules(
  prescriptions: PrescriptionInput[],
  insurance: InsuranceInput[],
  timeline: TimelineInput[] = [],
): { findings: FraudFinding[]; riskLevel: FraudRiskLevel; summary: string } {
  const findings: FraudFinding[] = [];
  const active = prescriptions.filter((m) => m.status !== "expired" && m.status !== "revoked");
  const activeIns = insurance.filter((i) => i.status !== "expired" && i.status !== "revoked");

  const providers = new Set(
    active.filter((m) => m.provider.trim()).map((m) => normalizeProvider(m.provider)),
  );
  if (providers.size >= 3) {
    findings.push({
      id: uid(),
      type: "doctor_shopping",
      severity: providers.size >= 4 ? "high" : "moderate",
      title: `Multiple prescribers (${providers.size}) detected`,
      detail: `${providers.size} distinct prescribing sources across ${active.length} active Rx — possible doctor shopping.`,
      recordsInvolved: active.map((m) => m.name).slice(0, 8),
      recommendation: "Reconcile with primary care before dispensing.",
    });
  }

  const byStem = new Map<string, PrescriptionInput[]>();
  for (const med of active) {
    const stem = normalizeDrug(med.name);
    if (!stem) continue;
    const list = byStem.get(stem) ?? [];
    list.push(med);
    byStem.set(stem, list);
  }

  for (const [, group] of byStem) {
    const provs = new Set(group.filter((m) => m.provider.trim()).map((m) => normalizeProvider(m.provider)));
    if (provs.size >= 2) {
      findings.push({
        id: uid(),
        type: "duplicate_rx",
        severity: "moderate",
        title: `Concurrent duplicate Rx: ${group[0]!.name}`,
        detail: `${group.length} active Rx for ${group[0]!.name} from ${provs.size} provider(s).`,
        recordsInvolved: group.map((m) => m.name),
        recommendation: "Deny duplicate fills; reconcile active prescriptions.",
      });
    }
  }

  for (const [, group] of byStem) {
    const dated = group
      .map((m) => ({ med: m, date: parseDate(m.recordDate) }))
      .filter((x): x is { med: PrescriptionInput; date: Date } => x.date !== null)
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    for (let i = 1; i < dated.length; i++) {
      const gap = daysBetween(dated[i - 1]!.date, dated[i]!.date);
      if (gap > 0 && gap < 25) {
        findings.push({
          id: uid(),
          type: "refill_anomaly",
          severity: gap < 14 ? "critical" : "high",
          title: `Early refill: ${dated[i]!.med.name}`,
          detail: `Refills only ${gap} day(s) apart — outside typical 30-day supply.`,
          recordsInvolved: [dated[i - 1]!.med.name, dated[i]!.med.name],
          recommendation: "Check PDMP before refill.",
        });
      }
    }
  }

  const controlled = active.filter(isControlled);
  const ctrlProviders = new Set(
    controlled.filter((m) => m.provider.trim()).map((m) => normalizeProvider(m.provider)),
  );
  if (controlled.length >= 2 && ctrlProviders.size >= 2) {
    findings.push({
      id: uid(),
      type: "controlled_substance_risk",
      severity: "critical",
      title: "Controlled substances from multiple sources",
      detail: `${controlled.length} controlled Rx from ${ctrlProviders.size} prescriber(s).`,
      recordsInvolved: controlled.map((m) => m.name),
      recommendation: "Mandatory PDMP review before dispensing.",
    });
  }

  const missingProvider = active.filter((m) => !m.provider.trim());
  if (missingProvider.length >= 2) {
    findings.push({
      id: uid(),
      type: "provider_anomaly",
      severity: "moderate",
      title: "Rx missing prescriber attribution",
      detail: `${missingProvider.length} active Rx lack documented prescriber.`,
      recordsInvolved: missingProvider.map((m) => m.name),
      recommendation: "Require prescriber before dispensing.",
    });
  }

  if (activeIns.length >= 2) {
    const carriers = new Set(activeIns.map((i) => normalizeProvider(i.provider || i.title)));
    if (carriers.size >= 2) {
      findings.push({
        id: uid(),
        type: "insurance_mismatch",
        severity: "moderate",
        title: "Multiple concurrent insurance policies",
        detail: `${activeIns.length} active insurance records from ${carriers.size} carriers.`,
        recordsInvolved: activeIns.map((i) => i.title),
        recommendation: "Verify coordination of benefits.",
      });
    }
  }

  const pharmacyKw = ["pharmacy", "dispense", "refill", "verification"];
  const recentPharmacy = timeline.filter((ev) => {
    const d = parseDate(ev.recordDate);
    if (!d) return false;
    const daysAgo = daysBetween(d, new Date());
    if (daysAgo > 14) return false;
    const blob = `${ev.title} ${ev.subtitle} ${ev.summary}`.toLowerCase();
    return pharmacyKw.some((k) => blob.includes(k));
  });
  if (recentPharmacy.length >= 3) {
    findings.push({
      id: uid(),
      type: "pattern_anomaly",
      severity: "moderate",
      title: "Clustered pharmacy activity",
      detail: `${recentPharmacy.length} pharmacy events in 14 days — unusual velocity.`,
      recordsInvolved: recentPharmacy.map((e) => e.title).slice(0, 6),
      recommendation: "Review for duplicate fills or early refills.",
    });
  }

  const riskLevel = aggregateRisk(findings);
  const summary =
    findings.length === 0
      ? `Analyzed ${active.length} Rx and ${activeIns.length} insurance record(s). No suspicious patterns (offline rules).`
      : `Offline fraud scan: ${findings.length} pattern flag(s) across ${active.length} prescription(s).`;

  return { findings, riskLevel, summary };
}
