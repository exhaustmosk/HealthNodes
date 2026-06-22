import type { Ionicons } from "@expo/vector-icons";

import {
  type AuthorizationPayload,
  verifySignature,
} from "@/lib/crypto";
import type { RecordKeyGrantPayload } from "@/lib/envelope";
import type { Database } from "@/lib/database.types";
import { expiresInLabel, timeAgo } from "@/lib/format";
import type { ConsentToken, SecurityLog } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type ConsentRow = Database["public"]["Tables"]["consent_tokens"]["Row"];
type SecurityLogRow = Database["public"]["Tables"]["security_logs"]["Row"];
type IoniconName = keyof typeof Ionicons.glyphMap;

function mapToken(row: ConsentRow): ConsentToken {
  const grants = Array.isArray(row.record_key_grants)
    ? (row.record_key_grants as RecordKeyGrantPayload[])
    : [];
  return {
    id: row.id,
    grantee: row.grantee,
    scope: row.scope,
    status: row.status,
    expiresLabel: expiresInLabel(row.expires_at),
    payloadHash: row.payload_hash,
    patientSignature: row.patient_signature,
    signatureAlgorithm: row.signature_algorithm ?? "Ed25519",
    authorizationPayload: row.authorization_payload as AuthorizationPayload | null,
    signatureVerified: Boolean(row.patient_signature && row.payload_hash),
    requestId: row.request_id,
    recordKeyGrants: grants,
  };
}

export async function fetchActiveConsents(): Promise<ConsentToken[]> {
  await supabase.rpc("expire_stale_consents");
  const { data, error } = await supabase
    .from("consent_tokens")
    .select("*")
    .eq("status", "active")
    .order("created_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapToken);
}

export async function revokeConsent(id: string): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { error } = await supabase
    .from("consent_tokens")
    .update({ status: "revoked" })
    .eq("id", id);
  if (error) throw error;

  if (user) {
    await supabase.from("authorization_proofs").insert({
      user_id: user.id,
      consent_id: id,
      event_type: "revoked",
      message: "Patient revoked signed authorization.",
    });
    await supabase.from("security_logs").insert({
      user_id: user.id,
      message: "Signed authorization key revoked by patient.",
      icon: "ban-outline",
    });
  }
}

/** Verify a consent token's patient signature against the profile public key. */
export async function verifyConsentSignature(consentId: string): Promise<boolean> {
  const { data: consent, error: consentError } = await supabase
    .from("consent_tokens")
    .select("*")
    .eq("id", consentId)
    .maybeSingle();
  if (consentError) throw consentError;
  if (!consent?.authorization_payload || !consent.patient_signature) return false;

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("public_key")
    .eq("id", consent.user_id)
    .maybeSingle();
  if (profileError) throw profileError;
  if (!profile?.public_key) return false;

  const payload = consent.authorization_payload as AuthorizationPayload;
  const valid = await verifySignature(
    payload,
    consent.patient_signature,
    profile.public_key,
  );

  await supabase.from("authorization_proofs").insert({
    user_id: consent.user_id,
    consent_id: consentId,
    event_type: "verified",
    payload_hash: consent.payload_hash,
    signature_valid: valid,
    message: valid
      ? "Patient authorization signature verified."
      : "Authorization signature verification failed.",
  });

  if (valid) {
    await supabase.from("security_logs").insert({
      user_id: consent.user_id,
      message: `Authorization signature verified for ${consent.grantee}.`,
      icon: "shield-checkmark-outline",
    });
  }

  return valid;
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
    createdAt: row.created_at,
  }));
}
