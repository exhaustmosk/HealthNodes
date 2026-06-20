import type { Database, RequestStatus } from "@/lib/database.types";
import { formatRecordDate, timeAgo } from "@/lib/format";
import type { AccessRequest } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type RequestRow = Database["public"]["Tables"]["access_requests"]["Row"];

function mapRequest(row: RequestRow): AccessRequest {
  const ts = new Date(row.requested_at);
  const time = ts.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
  return {
    id: row.id,
    entity: row.entity,
    doctor: row.doctor,
    department: row.department,
    purpose: row.purpose,
    requestedAt: timeAgo(row.requested_at),
    requestedDate: `${formatRecordDate(row.requested_at)} · ${time}`,
    requestedNodes: row.requested_nodes ?? [],
    notRequestedNodes: row.not_requested_nodes ?? [],
    accessDuration: row.access_duration,
    riskScore: row.risk_score,
    aiSummary: row.ai_summary,
    verified: row.verified,
    status: row.status,
  };
}

/** External entities that may request access. Used by the simulator to model
 *  an inbound request — the requested data is drawn from the user's real vault
 *  categories so every generated request is grounded in actual data. */
const REQUESTER_TEMPLATES: {
  entity: string;
  doctor: string;
  department: string;
  purpose: string;
  duration: string;
}[] = [
  { entity: "Apollo Hospital", doctor: "Dr. Abhishek Ranjan", department: "Cardiology", purpose: "Cardiology Consultation", duration: "24 Hours" },
  { entity: "Apponimed Pharmacy", doctor: "Pharmacy Verification", department: "Medication Safety", purpose: "Prescription Verification", duration: "1 Hour" },
  { entity: "Star Health Insurance", doctor: "Claims Desk", department: "Underwriting", purpose: "Claim Assessment", duration: "72 Hours" },
  { entity: "City General Hospital", doctor: "Dr. Kavitha Menon", department: "General Medicine", purpose: "Pre-admission Review", duration: "48 Hours" },
  { entity: "MedLab Diagnostics", doctor: "Lab Coordinator", department: "Pathology", purpose: "Test Result Sharing", duration: "12 Hours" },
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** Generate a realistic inbound access request, scoped to the user's own vault
 *  categories. This is the on-demand source for the Requests screen. */
export async function generateAccessRequest(userId: string): Promise<void> {
  const { data: categories } = await supabase
    .from("vault_categories")
    .select("label")
    .order("sort_order", { ascending: true });

  const labels = (categories ?? []).map((c) => c.label);
  const pool = labels.length > 0 ? labels : ["Prescriptions", "Allergies", "Lab Reports"];

  // Request 1–2 categories; the rest are explicitly "not requested".
  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const requested = shuffled.slice(0, 1 + Math.floor(Math.random() * 2));
  const notRequested = shuffled.filter((l) => !requested.includes(l)).slice(0, 3);

  const tmpl = pick(REQUESTER_TEMPLATES);
  const risk = pick(["Low", "Low", "Medium"]); // mostly low

  const { error } = await supabase.from("access_requests").insert({
    user_id: userId,
    entity: tmpl.entity,
    doctor: tmpl.doctor,
    department: tmpl.department,
    purpose: tmpl.purpose,
    requested_nodes: requested,
    not_requested_nodes: notRequested,
    access_duration: tmpl.duration,
    risk_score: risk,
    ai_summary:
      risk === "Low"
        ? `Request aligns with ${tmpl.purpose.toLowerCase()} scope. No overreach detected — only ${requested.join(" and ")} requested.`
        : `Broader-than-typical scope for ${tmpl.purpose.toLowerCase()}. Review the requested nodes before granting.`,
    verified: Math.random() > 0.2,
    status: "pending",
    requested_at: new Date().toISOString(),
  });
  if (error) throw error;
}

/** Pending requests awaiting the patient's decision. */
export async function fetchPendingRequests(): Promise<AccessRequest[]> {
  const { data, error } = await supabase
    .from("access_requests")
    .select("*")
    .eq("status", "pending")
    .order("requested_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapRequest);
}

function durationToInterval(duration: string): number {
  // returns milliseconds; defaults to 24h
  const match = /(\d+)\s*(hour|hr|day|min)/i.exec(duration);
  if (!match) return 24 * 60 * 60 * 1000;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit.startsWith("day")) return n * 24 * 60 * 60 * 1000;
  if (unit.startsWith("min")) return n * 60 * 1000;
  return n * 60 * 60 * 1000;
}

export type DecideRequestInput = {
  userId: string;
  request: AccessRequest;
  decision: RequestStatus;
};

/**
 * Approve or reject a request. Approving also mints a consent token and writes
 * an activity-log entry so the rest of the app reflects the decision.
 */
export async function decideRequest({
  userId,
  request,
  decision,
}: DecideRequestInput): Promise<void> {
  const { error } = await supabase
    .from("access_requests")
    .update({ status: decision })
    .eq("id", request.id);
  if (error) throw error;

  if (decision === "approved") {
    const expiresAt = new Date(
      Date.now() + durationToInterval(request.accessDuration),
    ).toISOString();

    await supabase.from("consent_tokens").insert({
      user_id: userId,
      request_id: request.id,
      grantee: `${request.doctor} (${request.entity})`,
      scope: request.requestedNodes.join(", "),
      status: "active",
      expires_at: expiresAt,
    });

    await supabase.from("activity_log").insert({
      user_id: userId,
      title: `Access granted to ${request.entity}`,
      subtitle: `${request.requestedNodes.join(", ")} · ${request.accessDuration} window`,
      type: "access",
    });
  }
}
