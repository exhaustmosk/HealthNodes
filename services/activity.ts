import type { Database } from "@/lib/database.types";
import { timeAgo } from "@/lib/format";
import type { ActivityItem } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type ActivityRow = Database["public"]["Tables"]["activity_log"]["Row"];

export async function fetchActivity(): Promise<ActivityItem[]> {
  const { data, error } = await supabase
    .from("activity_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(10);

  if (error) throw error;
  return (data ?? []).map((row: ActivityRow) => ({
    id: row.id,
    title: row.title,
    subtitle: row.subtitle,
    type: row.type,
    time: timeAgo(row.created_at),
    createdAt: row.created_at,
  }));
}

export type SnapshotStats = {
  records: number;
  permissions: number;
  securityScore: number;
  alerts: number;
};

/** Aggregate counters for the dashboard's "Health Snapshot" grid. */
export async function fetchSnapshotStats(): Promise<SnapshotStats> {
  const [records, permissions, profile, alerts] = await Promise.all([
    supabase.from("vault_records").select("id", { count: "exact", head: true }),
    supabase
      .from("consent_tokens")
      .select("id", { count: "exact", head: true })
      .eq("status", "active"),
    supabase.from("profiles").select("security_score").single(),
    supabase
      .from("graph_nodes")
      .select("id", { count: "exact", head: true })
      .eq("is_alert", true),
  ]);

  return {
    records: records.count ?? 0,
    permissions: permissions.count ?? 0,
    securityScore: profile.data?.security_score ?? 98,
    alerts: alerts.count ?? 0,
  };
}
