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
