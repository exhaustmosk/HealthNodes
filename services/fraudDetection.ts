import { INGEST_API_URL, isIngestConfigured } from "@/lib/config";
import {
  runLocalFraudDetectionRules,
  type InsuranceInput,
  type PrescriptionInput,
  type TimelineInput,
} from "@/lib/fraudDetectionRules";
import type { Database } from "@/lib/database.types";
import type {
  ConsentToken,
  FraudFinding,
  FraudReport,
  FraudRiskLevel,
  VaultCategory,
} from "@/lib/models";
import { supabase } from "@/lib/supabase";

const RX_SCOPE_LABELS = ["Prescriptions", "Medications", "Medications List"];
const INSURANCE_SCOPE_LABELS = ["Insurance", "Insurance Documents"];
const TIMELINE_SCOPE_LABELS = ["Medical Timeline", "Timeline", "Medical History"];

type ScanRow = Database["public"]["Tables"]["fraud_detection_scans"]["Row"];

function scopeMatches(scopes: string[], labels: string[]): boolean {
  return scopes.some((s) => labels.some((l) => s.includes(l) || l.includes(s)));
}

function recordToPrescription(record: {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  date: string;
  status: string;
  tags: string[];
  summary: string;
}): PrescriptionInput {
  return {
    id: record.id,
    name: record.title,
    dose: record.subtitle,
    provider: record.provider,
    recordDate: record.date,
    status: record.status,
    tags: record.tags,
    summary: record.summary,
  };
}

function recordToInsurance(record: {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  date: string;
  status: string;
  tags: string[];
  summary: string;
}): InsuranceInput {
  return {
    id: record.id,
    title: record.title,
    subtitle: record.subtitle,
    provider: record.provider,
    recordDate: record.date,
    status: record.status,
    tags: record.tags,
    summary: record.summary,
  };
}

function recordToTimeline(record: {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  date: string;
  status: string;
  tags: string[];
  summary: string;
}): TimelineInput {
  return {
    id: record.id,
    title: record.title,
    subtitle: record.subtitle,
    provider: record.provider,
    recordDate: record.date,
    status: record.status,
    tags: record.tags,
    summary: record.summary,
  };
}

export type FraudContext = {
  prescriptions: PrescriptionInput[];
  insuranceRecords: InsuranceInput[];
  timelineEvents: TimelineInput[];
  authorizationLabel: string;
  consentId: string | null;
};

/** Build fraud-analysis inputs from vault categories, optionally scoped by consent. */
export function buildFraudContext(
  categories: VaultCategory[],
  consent?: ConsentToken | null,
): FraudContext {
  const rxCat = categories.find((c) => c.slug === "rx");
  const insCat = categories.find((c) => c.slug === "insurance");
  const tlCat = categories.find((c) => c.slug === "timeline");

  let includeRx = true;
  let includeInsurance = true;
  let includeTimeline = true;
  let authorizationLabel = "Patient vault (self-service)";

  if (consent) {
    const scopes =
      consent.authorizationPayload?.scopes ??
      consent.scope.split(",").map((s) => s.trim());
    includeRx = scopeMatches(scopes, RX_SCOPE_LABELS);
    includeInsurance = scopeMatches(scopes, INSURANCE_SCOPE_LABELS);
    includeTimeline = scopeMatches(scopes, TIMELINE_SCOPE_LABELS);
    authorizationLabel = `Authorized: ${consent.grantee} · ${scopes.join(", ")}`;
  }

  return {
    prescriptions: includeRx ? (rxCat?.records ?? []).map(recordToPrescription) : [],
    insuranceRecords: includeInsurance ? (insCat?.records ?? []).map(recordToInsurance) : [],
    timelineEvents: includeTimeline ? (tlCat?.records ?? []).map(recordToTimeline) : [],
    authorizationLabel,
    consentId: consent?.id ?? null,
  };
}

type ApiFinding = {
  id: string;
  type: FraudFinding["type"];
  severity: FraudFinding["severity"];
  title: string;
  detail: string;
  records_involved?: string[];
  recommendation?: string;
};

type ApiResult = {
  findings: ApiFinding[];
  risk_level: FraudRiskLevel;
  prescription_count: number;
  insurance_count: number;
  used_ai: boolean;
  summary: string;
};

function mapFinding(row: ApiFinding): FraudFinding {
  return {
    id: row.id,
    type: row.type,
    severity: row.severity,
    title: row.title,
    detail: row.detail,
    recordsInvolved: row.records_involved ?? [],
    recommendation: row.recommendation ?? "",
  };
}

export class FraudDetectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FraudDetectionError";
  }
}

async function callFraudApi(
  patientId: string,
  context: FraudContext,
): Promise<{
  findings: FraudFinding[];
  riskLevel: FraudRiskLevel;
  summary: string;
  usedAi: boolean;
  prescriptionCount: number;
  insuranceCount: number;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);

  let response: Response;
  try {
    response = await fetch(`${INGEST_API_URL}/fraud/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        patient_id: patientId,
        consent_id: context.consentId,
        authorization_label: context.authorizationLabel,
        prescriptions: context.prescriptions.map((p) => ({
          id: p.id,
          name: p.name,
          dose: p.dose,
          provider: p.provider,
          record_date: p.recordDate,
          status: p.status,
          tags: p.tags,
          summary: p.summary,
        })),
        insurance_records: context.insuranceRecords.map((i) => ({
          id: i.id,
          title: i.title,
          subtitle: i.subtitle,
          provider: i.provider,
          record_date: i.recordDate,
          status: i.status,
          tags: i.tags,
          summary: i.summary,
        })),
        timeline_events: context.timelineEvents.map((t) => ({
          id: t.id,
          title: t.title,
          subtitle: t.subtitle,
          provider: t.provider,
          record_date: t.recordDate,
          status: t.status,
          tags: t.tags,
          summary: t.summary,
        })),
      }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      throw new FraudDetectionError("Fraud analysis timed out.");
    }
    throw new FraudDetectionError(
      `Can't reach the fraud detection backend at ${INGEST_API_URL}. Using offline rules.`,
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
    throw new FraudDetectionError(detail);
  }

  const data = (await response.json()) as ApiResult;
  return {
    findings: data.findings.map(mapFinding),
    riskLevel: data.risk_level,
    summary: data.summary,
    usedAi: data.used_ai,
    prescriptionCount: data.prescription_count,
    insuranceCount: data.insurance_count,
  };
}

function mapScanRow(row: ScanRow): FraudReport {
  const findings = (Array.isArray(row.findings) ? row.findings : []) as ApiFinding[];
  return {
    id: row.id,
    consentId: row.consent_id,
    authorization: row.authorization_label,
    riskLevel: row.risk_level as FraudRiskLevel,
    prescriptionCount: row.prescription_count,
    insuranceCount: row.insurance_count,
    findingCount: row.finding_count,
    findings: findings.map(mapFinding),
    summary: row.summary,
    usedAi: row.used_ai,
    createdAt: row.created_at,
  };
}

async function syncFraudAlertsToGraph(userId: string, findings: FraudFinding[]): Promise<void> {
  const alerts = findings.filter((f) => f.severity === "critical" || f.severity === "high");
  if (alerts.length === 0) return;

  const { data: parents } = await supabase
    .from("graph_nodes")
    .select("id, label")
    .eq("user_id", userId);

  const hub =
    parents?.find((n) => n.label === "Security") ??
    parents?.find((n) => n.label === "Medical profile") ??
    parents?.find((n) => n.label === "Medications");

  if (!hub) return;

  const { data: existing } = await supabase
    .from("graph_nodes")
    .select("label")
    .eq("user_id", userId)
    .eq("is_alert", true);

  const existingLabels = new Set((existing ?? []).map((n) => n.label));

  for (const finding of alerts.slice(0, 5)) {
    const label = `🚨 ${finding.title}`;
    if (existingLabels.has(label)) continue;
    await supabase.from("graph_nodes").insert({
      user_id: userId,
      parent_id: hub.id,
      label,
      node_group: "Alert",
      level: 3,
      is_alert: true,
      node_type: "FraudAlert",
    });
    existingLabels.add(label);
  }
}

/** Run fraud pattern detection and persist results + audit trail. */
export async function runFraudDetectionScan(
  userId: string,
  context: FraudContext,
): Promise<FraudReport> {
  const totalRecords =
    context.prescriptions.length +
    context.insuranceRecords.length +
    context.timelineEvents.length;

  if (totalRecords === 0) {
    throw new FraudDetectionError(
      "No prescription, insurance, or timeline records in scope. Upload vault records or widen consent scope.",
    );
  }

  if (context.prescriptions.length === 0 && context.insuranceRecords.length === 0) {
    throw new FraudDetectionError(
      "Need at least one prescription or insurance record to analyze fraud patterns.",
    );
  }

  let result: {
    findings: FraudFinding[];
    riskLevel: FraudRiskLevel;
    summary: string;
    usedAi: boolean;
    prescriptionCount: number;
    insuranceCount: number;
  };

  if (isIngestConfigured) {
    try {
      result = await callFraudApi(userId, context);
    } catch {
      const local = runLocalFraudDetectionRules(
        context.prescriptions,
        context.insuranceRecords,
        context.timelineEvents,
      );
      result = {
        ...local,
        usedAi: false,
        prescriptionCount: context.prescriptions.filter((p) => p.status !== "expired").length,
        insuranceCount: context.insuranceRecords.filter((i) => i.status !== "expired").length,
      };
    }
  } else {
    const local = runLocalFraudDetectionRules(
      context.prescriptions,
      context.insuranceRecords,
      context.timelineEvents,
    );
    result = {
      ...local,
      usedAi: false,
      prescriptionCount: context.prescriptions.filter((p) => p.status !== "expired").length,
      insuranceCount: context.insuranceRecords.filter((i) => i.status !== "expired").length,
    };
  }

  const { data, error } = await supabase
    .from("fraud_detection_scans")
    .insert({
      user_id: userId,
      consent_id: context.consentId,
      authorization_label: context.authorizationLabel,
      risk_level: result.riskLevel,
      prescription_count: result.prescriptionCount,
      insurance_count: result.insuranceCount,
      finding_count: result.findings.length,
      findings: result.findings as unknown as Database["public"]["Tables"]["fraud_detection_scans"]["Insert"]["findings"],
      summary: result.summary,
      used_ai: result.usedAi,
    })
    .select("*")
    .single();

  if (error) throw error;

  await syncFraudAlertsToGraph(userId, result.findings);

  const highPriority = result.findings.filter((f) =>
    ["critical", "high"].includes(f.severity),
  ).length;

  await Promise.all([
    supabase.from("activity_log").insert({
      user_id: userId,
      title: "Fraud pattern scan completed",
      subtitle: `${result.findings.length} flag(s) · ${result.riskLevel} risk · ${context.authorizationLabel}`,
      type: "scan",
    }),
    supabase.from("security_logs").insert({
      user_id: userId,
      message:
        highPriority > 0
          ? `Fraud Pattern Daemon: ${highPriority} high-priority prescription/insurance anomaly(ies) detected.`
          : "Fraud Pattern Daemon: no suspicious prescription or insurance patterns detected.",
      icon: highPriority > 0 ? "alert-circle-outline" : "shield-checkmark-outline",
    }),
  ]);

  return mapScanRow(data as ScanRow);
}

export async function fetchLatestFraudScan(): Promise<FraudReport | null> {
  const { data, error } = await supabase
    .from("fraud_detection_scans")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data ? mapScanRow(data as ScanRow) : null;
}
