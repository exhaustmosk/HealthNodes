import type { Ionicons } from "@expo/vector-icons";

import type { Database } from "@/lib/database.types";
import { expiresInLabel, timeAgo } from "@/lib/format";
import type { ConsentToken, SecurityLog } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type ConsentRow = Database["public"]["Tables"]["consent_tokens"]["Row"];
type SecurityLogRow = Database["public"]["Tables"]["security_logs"]["Row"];
type IoniconName = keyof typeof Ionicons.glyphMap;

function mapToken(row: ConsentRow): ConsentToken {
  return {
    id: row.id,
    grantee: row.grantee,
    scope: row.scope,
    status: row.status,
    expiresLabel: expiresInLabel(row.expires_at),
  };
}

export async function fetchActiveConsents(): Promise<ConsentToken[]> {
  const { data, error } = await supabase
    .from("consent_tokens")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapToken);
}

export async function revokeConsent(id: string): Promise<void> {
  const { error } = await supabase
    .from("consent_tokens")
    .update({ status: "revoked" })
    .eq("id", id);
  if (error) throw error;
}

/** Append a security-audit entry for the signed-in user. */
export async function addSecurityLog(
  message: string,
  icon = "shield-checkmark-outline",
): Promise<void> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("Not signed in.");

  const { error } = await supabase
    .from("security_logs")
    .insert({ user_id: user.id, message, icon });
  if (error) throw error;
}

export async function fetchSecurityLogs(): Promise<SecurityLog[]> {
  const { data, error } = await supabase
    .from("security_logs")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) throw error;
  return (data ?? []).map((row: SecurityLogRow) => ({
    id: row.id,
    message: row.message,
    icon: row.icon as IoniconName,
    time: timeAgo(row.created_at),
  }));
}
