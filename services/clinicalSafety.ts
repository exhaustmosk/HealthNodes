import { INGEST_API_URL, isIngestConfigured } from "@/lib/config";
import {
  runLocalClinicalSafetyRules,
  type AllergyInput,
  type MedicationInput,
} from "@/lib/clinicalSafetyRules";
import type { Database } from "@/lib/database.types";
import type {
  ClinicalSafetyFinding,
  ClinicalSafetyReport,
  ClinicalSafetyRiskLevel,
  ConsentToken,
  VaultCategory,
} from "@/lib/models";
import { supabase } from "@/lib/supabase";

const RX_SCOPE_LABELS = ["Prescriptions", "Medications", "Medications List"];
const ALLERGY_SCOPE_LABELS = ["Allergies"];

type ScanRow = Database["public"]["Tables"]["clinical_safety_scans"]["Row"];

function recordToMedication(record: {
  id: string;
  title: string;
  subtitle: string;
  status: string;
  provider: string;
}): MedicationInput {
  return {
    id: record.id,
    name: record.title,
    dose: record.subtitle,
    status: record.status,
    provider: record.provider,
  };
}

function recordToAllergy(record: {
  id: string;
  title: string;
  subtitle: string;
  status: string;
}): AllergyInput {
  return {
    id: record.id,
    allergen: record.title,
    severity: record.subtitle,
    status: record.status,
  };
}

export type ClinicalContext = {
  medications: MedicationInput[];
  allergies: AllergyInput[];
  authorizationLabel: string;
  consentId: string | null;
};

/** Build medication + allergy inputs from vault categories, optionally scoped by consent. */
export function buildClinicalContext(
  categories: VaultCategory[],
  consent?: ConsentToken | null,
): ClinicalContext {
  const rxCat = categories.find((c) => c.slug === "rx");
  const allergyCat = categories.find((c) => c.slug === "allergy");

  let includeRx = true;
  let includeAllergies = true;
  let authorizationLabel = "Patient vault (self-service)";

  if (consent) {
    const scopes =
      consent.authorizationPayload?.scopes ??
      consent.scope.split(",").map((s) => s.trim());
    includeRx = scopes.some((s) => RX_SCOPE_LABELS.some((l) => s.includes(l) || l.includes(s)));
    includeAllergies = scopes.some((s) =>
      ALLERGY_SCOPE_LABELS.some((l) => s.includes(l) || l.includes(s)),
    );
    authorizationLabel = `Authorized: ${consent.grantee} · ${scopes.join(", ")}`;
  }

  const medications = includeRx
    ? (rxCat?.records ?? []).map(recordToMedication)
    : [];
  const allergies = includeAllergies
    ? (allergyCat?.records ?? []).map(recordToAllergy)
    : [];

  return {
    medications,
    allergies,
    authorizationLabel,
    consentId: consent?.id ?? null,
  };
}

type ApiFinding = {
  id: string;
  type: ClinicalSafetyFinding["type"];
  severity: ClinicalSafetyFinding["severity"];
  title: string;
  detail: string;
  medications_involved?: string[];
  recommendation?: string;
};

type ApiResult = {
  findings: ApiFinding[];
  risk_level: ClinicalSafetyRiskLevel;
  medication_count: number;
  allergy_count: number;
  used_ai: boolean;
  summary: string;
};

function mapFinding(row: ApiFinding): ClinicalSafetyFinding {
  return {
    id: row.id,
    type: row.type,
    severity: row.severity,
    title: row.title,
    detail: row.detail,
    medicationsInvolved: row.medications_involved ?? [],
    recommendation: row.recommendation ?? "",
  };
}

export class ClinicalSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClinicalSafetyError";
  }
}

async function callSafetyApi(
  patientId: string,
  context: ClinicalContext,
): Promise<{ findings: ClinicalSafetyFinding[]; riskLevel: ClinicalSafetyRiskLevel; summary: string; usedAi: boolean; medicationCount: number; allergyCount: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);

  let response: Response;
  try {
    response = await fetch(`${INGEST_API_URL}/clinical-safety/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        patient_id: patientId,
        consent_id: context.consentId,
        authorization_label: context.authorizationLabel,
        medications: context.medications,
        allergies: context.allergies,
        include_expired: true,
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      throw new ClinicalSafetyError("Safety analysis timed out.");
    }
    throw new ClinicalSafetyError(
      `Can't reach the clinical safety backend at ${INGEST_API_URL}. Using offline rules.`,
    );
  }
  clearTimeout(timer);

  if (!response.ok) {
    let detail = `Server responded ${response.status}.`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body?.detail) detail = body.detail;
    } catch {
      /* ignore */
    }
    throw new ClinicalSafetyError(detail);
  }

  const data = (await response.json()) as ApiResult;
  return {
    findings: data.findings.map(mapFinding),
    riskLevel: data.risk_level,
    summary: data.summary,
    usedAi: data.used_ai,
    medicationCount: data.medication_count,
    allergyCount: data.allergy_count,
  };
}

function mapScanRow(row: ScanRow): ClinicalSafetyReport {
  const findings = (Array.isArray(row.findings) ? row.findings : []) as ApiFinding[];
  return {
    id: row.id,
    consentId: row.consent_id,
    authorization: row.authorization_label,
    riskLevel: row.risk_level as ClinicalSafetyRiskLevel,
    medicationCount: row.medication_count,
    allergyCount: row.allergy_count,
    findingCount: row.finding_count,
    findings: findings.map(mapFinding),
    summary: row.summary,
    usedAi: row.used_ai,
    createdAt: row.created_at,
  };
}

/** Run a clinical safety scan and persist results + audit trail. */
export async function runClinicalSafetyScan(
  userId: string,
  context: ClinicalContext,
): Promise<ClinicalSafetyReport> {
  if (context.medications.length === 0 && context.allergies.length === 0) {
    throw new ClinicalSafetyError(
      "No authorized prescription or allergy records to analyze. Upload prescriptions or approve a scoped consent first.",
    );
  }

  let result: {
    findings: ClinicalSafetyFinding[];
    riskLevel: ClinicalSafetyRiskLevel;
    summary: string;
    usedAi: boolean;
    medicationCount: number;
    allergyCount: number;
  };

  if (isIngestConfigured) {
    try {
      result = await callSafetyApi(userId, context);
    } catch {
      const local = runLocalClinicalSafetyRules(context.medications, context.allergies, true);
      result = {
        ...local,
        usedAi: false,
        medicationCount: context.medications.filter((m) => m.status !== "expired").length,
        allergyCount: context.allergies.length,
      };
    }
  } else {
    const local = runLocalClinicalSafetyRules(context.medications, context.allergies, true);
    result = {
      ...local,
      usedAi: false,
      medicationCount: context.medications.filter((m) => m.status !== "expired").length,
      allergyCount: context.allergies.length,
    };
  }

  const { data, error } = await supabase
    .from("clinical_safety_scans")
    .insert({
      user_id: userId,
      consent_id: context.consentId,
      authorization_label: context.authorizationLabel,
      risk_level: result.riskLevel,
      medication_count: result.medicationCount,
      allergy_count: result.allergyCount,
      finding_count: result.findings.length,
      findings: result.findings as unknown as Database["public"]["Tables"]["clinical_safety_scans"]["Insert"]["findings"],
      summary: result.summary,
      used_ai: result.usedAi,
    })
    .select("*")
    .single();

  if (error) throw error;

  await syncSafetyAlertsToGraph(userId, result.findings);

  const highPriority = result.findings.filter((f) =>
    ["critical", "high"].includes(f.severity),
  ).length;

  await Promise.all([
    supabase.from("activity_log").insert({
      user_id: userId,
      title: "Clinical Safety Agent scan completed",
      subtitle: `${result.findings.length} finding(s) · ${result.riskLevel} risk · ${context.authorizationLabel}`,
      type: "scan",
    }),
    supabase.from("security_logs").insert({
      user_id: userId,
      message:
        highPriority > 0
          ? `Clinical Safety Agent: ${highPriority} high-priority medication safety finding(s).`
          : "Clinical Safety Agent: no critical medication safety conflicts detected.",
      icon: highPriority > 0 ? "alert-circle-outline" : "shield-checkmark-outline",
    }),
  ]);

  return mapScanRow(data as ScanRow);
}

/** Upsert alert nodes on the Health Brain graph for critical/high findings. */
async function syncSafetyAlertsToGraph(
  userId: string,
  findings: ClinicalSafetyFinding[],
): Promise<void> {
  const alerts = findings.filter((f) => f.severity === "critical" || f.severity === "high");
  if (alerts.length === 0) return;

  const { data: parents } = await supabase
    .from("graph_nodes")
    .select("id, label")
    .eq("user_id", userId);

  const medHub =
    parents?.find((n) => n.label === "Medications") ??
    parents?.find((n) => n.label === "Medical profile") ??
    parents?.find((n) => n.label === "Medical history");

  if (!medHub) return;

  const { data: existing } = await supabase
    .from("graph_nodes")
    .select("label")
    .eq("user_id", userId)
    .eq("is_alert", true);

  const existingLabels = new Set((existing ?? []).map((n) => n.label));

  for (const finding of alerts.slice(0, 5)) {
    const label = `⚠ ${finding.title}`;
    if (existingLabels.has(label)) continue;
    await supabase.from("graph_nodes").insert({
      user_id: userId,
      parent_id: medHub.id,
      label,
      node_group: "Alert",
      level: 3,
      is_alert: true,
      node_type: "SafetyAlert",
    });
    existingLabels.add(label);
  }
}

export async function fetchLatestSafetyScan(): Promise<ClinicalSafetyReport | null> {
  const { data, error } = await supabase
    .from("clinical_safety_scans")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data ? mapScanRow(data as ScanRow) : null;
}

export async function fetchSafetyScanHistory(limit = 10): Promise<ClinicalSafetyReport[]> {
  const { data, error } = await supabase
    .from("clinical_safety_scans")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw error;
  return (data ?? []).map((row) => mapScanRow(row as ScanRow));
}
