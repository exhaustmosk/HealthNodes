import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { TemporaryAccessKey } from "../types/access";

export type AiSecurityCheckResult = {
  allowed: boolean;
  notes: string[];
  clinicalRisk: string | null;
  fraudRisk: string | null;
  usedLiveAgents: boolean;
};

type ScanRow = {
  risk_level: string;
  finding_count: number;
  summary: string;
  created_at: string;
};

type PlainRecord = {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  status: string;
  category_slug: string;
};

const RX_LABELS = ["Prescriptions", "Medications", "Medications List"];
const ALLERGY_LABELS = ["Allergies"];
const INSURANCE_LABELS = ["Insurance", "Insurance Documents"];

function scopeMatches(scopes: string[], labels: string[]): boolean {
  return scopes.some((s) => labels.some((l) => s.includes(l) || l.includes(s)));
}

async function fetchLatestScan(
  client: SupabaseClient,
  table: "clinical_safety_scans" | "fraud_detection_scans",
  userId: string,
): Promise<ScanRow | null> {
  const { data } = await client
    .from(table)
    .select("risk_level, finding_count, summary, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data as ScanRow | null;
}

async function fetchPlaintextRecords(
  client: SupabaseClient,
  userId: string,
  scopes: string[],
): Promise<PlainRecord[]> {
  const { data: categories } = await client
    .from("vault_categories")
    .select("id, slug, label")
    .eq("user_id", userId);

  if (!categories?.length) return [];

  const allowedCategoryIds = categories
    .filter((c) => {
      const label = c.label as string;
      const slug = c.slug as string;
      return (
        scopeMatches(scopes, [label]) ||
        (slug === "rx" && scopeMatches(scopes, RX_LABELS)) ||
        (slug === "allergy" && scopeMatches(scopes, ALLERGY_LABELS)) ||
        (slug === "insurance" && scopeMatches(scopes, INSURANCE_LABELS))
      );
    })
    .map((c) => c.id as string);

  if (!allowedCategoryIds.length) return [];

  const { data: rows } = await client
    .from("vault_records")
    .select("id, title, subtitle, provider, status, category_id, encryption_version")
    .eq("user_id", userId)
    .in("category_id", allowedCategoryIds)
    .lt("encryption_version", 1);

  const slugById = new Map(categories.map((c) => [c.id as string, c.slug as string]));

  return (rows ?? []).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    subtitle: (r.subtitle as string) ?? "",
    provider: (r.provider as string) ?? "",
    status: r.status as string,
    category_slug: slugById.get(r.category_id as string) ?? "unknown",
  }));
}

async function callClinicalSafetyApi(
  ingestUrl: string,
  patientId: string,
  scopes: string[],
  records: PlainRecord[],
): Promise<{ risk_level: string; finding_count: number; summary: string } | null> {
  const medications = records
    .filter((r) => r.category_slug === "rx")
    .map((r) => ({
      id: r.id,
      name: r.title,
      dose: r.subtitle,
      status: r.status,
      provider: r.provider,
    }));
  const allergies = records
    .filter((r) => r.category_slug === "allergy")
    .map((r) => ({
      id: r.id,
      allergen: r.title,
      severity: r.subtitle,
      status: r.status,
    }));

  if (medications.length === 0 && allergies.length === 0) return null;

  try {
    const res = await fetch(`${ingestUrl.replace(/\/$/, "")}/clinical-safety/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        patient_id: patientId,
        authorization_label: `Gatekeeper scopes: ${scopes.join(", ")}`,
        medications,
        allergies,
        include_expired: true,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { risk_level: string; finding_count: number; summary: string };
  } catch {
    return null;
  }
}

async function callFraudApi(
  ingestUrl: string,
  patientId: string,
  scopes: string[],
  records: PlainRecord[],
): Promise<{ risk_level: string; finding_count: number; summary: string } | null> {
  const prescriptions = records
    .filter((r) => r.category_slug === "rx")
    .map((r) => ({
      id: r.id,
      name: r.title,
      dose: r.subtitle,
      provider: r.provider,
      record_date: "",
      status: r.status,
      tags: [],
      summary: "",
    }));
  const insurance = records
    .filter((r) => r.category_slug === "insurance")
    .map((r) => ({
      id: r.id,
      title: r.title,
      subtitle: r.subtitle,
      provider: r.provider,
      record_date: "",
      status: r.status,
      tags: [],
      summary: "",
    }));

  if (prescriptions.length === 0 && insurance.length === 0) return null;

  try {
    const res = await fetch(`${ingestUrl.replace(/\/$/, "")}/fraud/analyze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        patient_id: patientId,
        authorization_label: `Gatekeeper scopes: ${scopes.join(", ")}`,
        prescriptions,
        insurance_records: insurance,
        timeline_events: [],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { risk_level: string; finding_count: number; summary: string };
  } catch {
    return null;
  }
}

function isBlockingRisk(level: string | null | undefined): boolean {
  return level === "critical" || level === "high";
}

/**
 * AI Security Checks — combines persisted patient scan history with live agent calls
 * when plaintext legacy records exist. E2EE vault rows remain opaque server-side;
 * latest on-device scan results in Supabase are used as the primary gate signal.
 */
export async function runAiSecurityChecks(
  tempKey: TemporaryAccessKey,
  deps: {
    supabaseUrl?: string;
    supabaseServiceRoleKey?: string;
    ingestApiUrl?: string;
  },
): Promise<AiSecurityCheckResult> {
  const notes: string[] = [];
  let clinicalRisk: string | null = null;
  let fraudRisk: string | null = null;
  let usedLiveAgents = false;

  if (deps.supabaseUrl && deps.supabaseServiceRoleKey) {
    const client = createClient(deps.supabaseUrl, deps.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const [safetyScan, fraudScan] = await Promise.all([
      fetchLatestScan(client, "clinical_safety_scans", tempKey.patientId),
      fetchLatestScan(client, "fraud_detection_scans", tempKey.patientId),
    ]);

    if (safetyScan) {
      clinicalRisk = safetyScan.risk_level;
      notes.push(`Clinical Safety (cached): ${safetyScan.risk_level} · ${safetyScan.summary}`);
    }
    if (fraudScan) {
      fraudRisk = fraudScan.risk_level;
      notes.push(`Fraud Pattern (cached): ${fraudScan.risk_level} · ${fraudScan.summary}`);
    }

    if (deps.ingestApiUrl) {
      const plain = await fetchPlaintextRecords(client, tempKey.patientId, tempKey.scopes);
      if (plain.length > 0) {
        const [liveSafety, liveFraud] = await Promise.all([
          callClinicalSafetyApi(deps.ingestApiUrl, tempKey.patientId, tempKey.scopes, plain),
          callFraudApi(deps.ingestApiUrl, tempKey.patientId, tempKey.scopes, plain),
        ]);
        if (liveSafety) {
          usedLiveAgents = true;
          clinicalRisk = liveSafety.risk_level;
          notes.push(`Clinical Safety (live): ${liveSafety.summary}`);
        }
        if (liveFraud) {
          usedLiveAgents = true;
          fraudRisk = liveFraud.risk_level;
          notes.push(`Fraud Pattern (live): ${liveFraud.summary}`);
        }
      } else {
        notes.push(
          "Vault records are E2EE — live agent analysis uses cached scan results from the patient device.",
        );
      }
    }
  } else {
    notes.push("AI security checks skipped — Supabase not configured on gatekeeper.");
  }

  const allowed = !isBlockingRisk(clinicalRisk) && !isBlockingRisk(fraudRisk);

  if (!allowed) {
    notes.push("Access blocked pending review of critical/high AI security findings.");
  }

  return { allowed, notes, clinicalRisk, fraudRisk, usedLiveAgents };
}
