/**
 * Offline clinical safety rules — mirrors backend heuristics when the Python
 * API is unreachable. Not exhaustive; the backend + LLM path is preferred.
 */

import type { ClinicalSafetyFinding, ClinicalSafetyRiskLevel } from "@/lib/models";

export type MedicationInput = {
  id: string;
  name: string;
  dose: string;
  status: string;
  provider: string;
};

export type AllergyInput = {
  id: string;
  allergen: string;
  severity: string;
  status: string;
};

const INTERACTION_RULES: {
  groupA: string[];
  groupB: string[];
  severity: ClinicalSafetyFinding["severity"];
  title: string;
  recommendation: string;
}[] = [
  {
    groupA: ["atorvastatin", "simvastatin", "rosuvastatin"],
    groupB: ["azithromycin", "clarithromycin", "erythromycin"],
    severity: "high",
    title: "Statin + macrolide interaction",
    recommendation:
      "Macrolides can raise statin levels. Consider holding the statin or choosing an alternative antibiotic.",
  },
  {
    groupA: ["warfarin"],
    groupB: ["aspirin", "ibuprofen", "naproxen", "diclofenac"],
    severity: "high",
    title: "Anticoagulant + NSAID bleeding risk",
    recommendation: "Avoid routine co-prescription — elevated GI bleeding risk.",
  },
  {
    groupA: ["amlodipine"],
    groupB: ["simvastatin"],
    severity: "moderate",
    title: "Amlodipine elevates simvastatin exposure",
    recommendation: "Limit simvastatin to 20 mg daily when combined with amlodipine.",
  },
];

const ALLERGY_DRUG_MAP: Record<string, string[]> = {
  penicillin: ["penicillin", "amoxicillin", "ampicillin", "augmentin", "piperacillin"],
  ibuprofen: ["ibuprofen", "naproxen", "ketorolac", "diclofenac", "nsaid"],
};

function normalizeDrug(name: string): string {
  return name.replace(/\s+\d.*$/i, "").trim().toLowerCase().replace(/[^a-z0-9/+-]/g, "");
}

function drugStems(med: MedicationInput): Set<string> {
  const stems = new Set<string>();
  const raw = `${med.name} ${med.dose}`.toLowerCase();
  for (const token of raw.split(/[\s,;/]+/)) {
    const t = token.replace(/[^a-z0-9]/g, "");
    if (t.length >= 4) stems.add(t);
  }
  stems.add(normalizeDrug(med.name));
  return stems;
}

function matchesGroup(stems: Set<string>, group: string[]): boolean {
  return group.some((g) => stems.has(g) || [...stems].some((s) => s.includes(g)));
}

function uid(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function severityRank(sev: ClinicalSafetyFinding["severity"]): number {
  return { critical: 4, high: 3, moderate: 2, low: 1, info: 0 }[sev];
}

function aggregateRisk(findings: ClinicalSafetyFinding[]): ClinicalSafetyRiskLevel {
  if (findings.length === 0) return "none";
  const top = Math.max(...findings.map((f) => severityRank(f.severity)));
  if (top >= 4) return "critical";
  if (top >= 3) return "high";
  if (top >= 2) return "moderate";
  if (top >= 1) return "low";
  return "none";
}

export function runLocalClinicalSafetyRules(
  medications: MedicationInput[],
  allergies: AllergyInput[],
  includeExpired = false,
): { findings: ClinicalSafetyFinding[]; riskLevel: ClinicalSafetyRiskLevel; summary: string } {
  const activeMeds = includeExpired
    ? medications
    : medications.filter((m) => m.status !== "expired" && m.status !== "revoked");
  const historyMeds = includeExpired ? medications : activeMeds;
  const activeAllergies = allergies.filter(
    (a) => a.status !== "expired" && a.status !== "revoked",
  );

  const findings: ClinicalSafetyFinding[] = [];

  const byStem = new Map<string, MedicationInput[]>();
  for (const med of activeMeds) {
    const stem = normalizeDrug(med.name);
    if (!stem) continue;
    const list = byStem.get(stem) ?? [];
    list.push(med);
    byStem.set(stem, list);
  }
  for (const [, group] of byStem) {
    if (group.length < 2) continue;
    findings.push({
      id: uid(),
      type: "duplicate_medication",
      severity: "moderate",
      title: `Duplicate therapy: ${group[0]!.name}`,
      detail: `The same medication appears ${group.length} times: ${group.map((m) => m.name).join(", ")}.`,
      medicationsInvolved: group.map((m) => m.name),
      recommendation: "Confirm whether duplicates are intentional or a charting error.",
    });
  }

  for (const rule of INTERACTION_RULES) {
    const matchedA: string[] = [];
    const matchedB: string[] = [];
    for (const med of historyMeds) {
      const stems = drugStems(med);
      if (matchesGroup(stems, rule.groupA)) matchedA.push(med.name);
      if (matchesGroup(stems, rule.groupB)) matchedB.push(med.name);
    }
    if (matchedA.length && matchedB.length) {
      findings.push({
        id: uid(),
        type: "drug_interaction",
        severity: rule.severity,
        title: rule.title,
        detail: `Potential interaction between ${matchedA.join(", ")} and ${matchedB.join(", ")}.`,
        medicationsInvolved: [...new Set([...matchedA, ...matchedB])],
        recommendation: rule.recommendation,
      });
    }
  }

  for (const allergy of activeAllergies) {
    const key = normalizeDrug(allergy.allergen);
    const crossList = ALLERGY_DRUG_MAP[key] ?? [key];
    for (const med of activeMeds) {
      const stems = drugStems(med);
      if (crossList.some((c) => matchesGroup(stems, [c]))) {
        const severe =
          /severe|anaphyl/i.test(allergy.severity) ? "critical" : ("high" as const);
        findings.push({
          id: uid(),
          type: "allergy_conflict",
          severity: severe,
          title: `Allergy conflict: ${med.name} vs ${allergy.allergen}`,
          detail: `Documented ${allergy.allergen} allergy may contraindicate ${med.name}.`,
          medicationsInvolved: [med.name],
          recommendation: "Requires clinician review before dispensing.",
        });
      }
    }
  }

  if (activeMeds.length >= 5) {
    findings.push({
      id: uid(),
      type: "safety_risk",
      severity: "moderate",
      title: "Polypharmacy review recommended",
      detail: `${activeMeds.length} active medications — elevated interaction and adherence risk.`,
      medicationsInvolved: activeMeds.map((m) => m.name),
      recommendation: "Schedule medication reconciliation with a clinician or pharmacist.",
    });
  }

  const riskLevel = aggregateRisk(findings);
  const summary =
    findings.length === 0
      ? `Analyzed ${activeMeds.length} medication(s) and ${activeAllergies.length} allergie(s). No issues detected (offline rules).`
      : `Offline scan: ${findings.length} finding(s) across ${activeMeds.length} medication(s).`;

  return { findings, riskLevel, summary };
}
