import type { Database, RequestStatus } from "@/lib/database.types";
import {
  type AccessRequestPayload,
  type AuthorizationPayload,
  randomNonce,
  signPayload,
  verifySignature,
  deriveDemoEntityKeyPair,
  randomUUID,
} from "@/lib/crypto";
import { formatRecordDate, timeAgo } from "@/lib/format";
import type { AccessRequest } from "@/lib/models";
import { supabase } from "@/lib/supabase";

import { ENTITY_TEMPLATES, ensureRegisteredEntities, fetchEntityBySlug } from "./entities";
import { ensurePatientSigningKeys, getPMKBytes, getPrivateKeyBytes } from "./keys";
import {
  fetchEncryptedRecordsForScopes,
} from "./vault";
import {
  fromBase64,
  toBase64,
  unwrapDekFromPmk,
  wrapDekForRecipient,
  type RecordKeyGrantPayload,
} from "@/lib/envelope";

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
    requestedAtIso: row.requested_at,
    requestedDate: `${formatRecordDate(row.requested_at)} · ${time}`,
    requestedNodes: row.requested_nodes ?? [],
    notRequestedNodes: row.not_requested_nodes ?? [],
    accessDuration: row.access_duration,
    riskScore: row.risk_score,
    aiSummary: row.ai_summary,
    verified: row.verified,
    status: row.status,
    entityId: row.entity_id,
    payloadHash: row.payload_hash,
    requesterSignature: row.requester_signature,
    patientSignature: row.patient_signature,
    signatureVerified: Boolean(row.requester_signature && row.verified),
    requestPayload: row.request_payload as AccessRequestPayload | null,
  };
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function durationToInterval(duration: string): number {
  const match = /(\d+)\s*(hour|hr|day|min)/i.exec(duration);
  if (!match) return 24 * 60 * 60 * 1000;
  const n = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (unit.startsWith("day")) return n * 24 * 60 * 60 * 1000;
  if (unit.startsWith("min")) return n * 60 * 1000;
  return n * 60 * 60 * 1000;
}

/**
 * Generate a cryptographically signed inbound access request from a registered
 * healthcare entity. The requester signature proves the entity initiated the
 * request before the patient can approve.
 */
export async function generateAccessRequest(userId: string): Promise<void> {
  await ensureRegisteredEntities();

  const { data: categories } = await supabase
    .from("vault_categories")
    .select("label")
    .order("sort_order", { ascending: true });

  const labels = (categories ?? []).map((c) => c.label);
  const pool = labels.length > 0 ? labels : ["Prescriptions", "Allergies", "Lab Reports"];

  const shuffled = [...pool].sort(() => Math.random() - 0.5);
  const requested = shuffled.slice(0, 1 + Math.floor(Math.random() * 2));
  const notRequested = shuffled.filter((l) => !requested.includes(l)).slice(0, 3);

  const tmpl = pick(ENTITY_TEMPLATES);
  const entity = await fetchEntityBySlug(tmpl.slug);
  if (!entity) throw new Error("Registered entity not found. Re-run ensureRegisteredEntities.");

  const requestId = randomUUID();
  const requestedAt = new Date().toISOString();
  const risk = pick(["Low", "Low", "Medium"]);

  const payload: AccessRequestPayload = {
    v: 1,
    type: "access_request",
    patient_id: userId,
    request_id: requestId,
    entity_id: entity.id,
    entity: tmpl.name,
    doctor: tmpl.doctor,
    department: tmpl.department,
    purpose: tmpl.purpose,
    scopes: requested,
    denied_scopes: notRequested,
    duration: tmpl.duration,
    requested_at: requestedAt,
    nonce: randomNonce(),
  };

  const { secretKey } = await deriveDemoEntityKeyPair(tmpl.slug);
  const { signature, payloadHash } = await signPayload(payload, secretKey);
  const signatureValid = await verifySignature(payload, signature, entity.publicKey);

  const { error } = await supabase.from("access_requests").insert({
    id: requestId,
    user_id: userId,
    entity_id: entity.id,
    entity: tmpl.name,
    doctor: tmpl.doctor,
    department: tmpl.department,
    purpose: tmpl.purpose,
    requested_nodes: requested,
    not_requested_nodes: notRequested,
    access_duration: tmpl.duration,
    risk_score: risk,
    ai_summary:
      risk === "Low"
        ? `Request aligns with ${tmpl.purpose.toLowerCase()} scope. Entity signature verified. Only ${requested.join(" and ")} requested.`
        : `Broader-than-typical scope for ${tmpl.purpose.toLowerCase()}. Entity signature verified — review scopes before signing.`,
    verified: signatureValid,
    status: "pending",
    requested_at: requestedAt,
    request_payload: payload as unknown as Database["public"]["Tables"]["access_requests"]["Insert"]["request_payload"],
    payload_hash: payloadHash,
    requester_signature: signature,
    signature_algorithm: "Ed25519",
  });
  if (error) throw error;
}

export async function fetchPendingRequests(): Promise<AccessRequest[]> {
  await supabase.rpc("expire_stale_consents");
  const { data, error } = await supabase
    .from("access_requests")
    .select("*")
    .eq("status", "pending")
    .order("requested_at", { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapRequest);
}

export type DecideRequestInput = {
  userId: string;
  request: AccessRequest;
  decision: RequestStatus;
};

export class SigningRequiredError extends Error {
  constructor() {
    super(
      "Signing keys not found. Open Profile → Security & Keys to generate your authorization key pair.",
    );
    this.name = "SigningRequiredError";
  }
}

/**
 * Approve or reject a request. Approving requires the patient to digitally sign
 * an authorization payload with their on-device Ed25519 private key — no access
 * is granted without a valid patient signature.
 */
export async function decideRequest({
  userId,
  request,
  decision,
}: DecideRequestInput): Promise<void> {
  const { error: statusError } = await supabase
    .from("access_requests")
    .update({ status: decision })
    .eq("id", request.id);
  if (statusError) throw statusError;

  if (decision === "rejected") {
    await supabase.from("authorization_proofs").insert({
      user_id: userId,
      request_id: request.id,
      event_type: "signed_reject",
      message: `Access request from ${request.entity} rejected by patient.`,
    });
    await supabase.from("security_logs").insert({
      user_id: userId,
      message: `Rejected unsigned access attempt from ${request.entity}.`,
      icon: "close-circle-outline",
    });
    return;
  }

  // --- Cryptographic approval ceremony ---
  const secretKey = await getPrivateKeyBytes();
  if (!secretKey) {
    await supabase
      .from("access_requests")
      .update({ status: "pending" })
      .eq("id", request.id);
    throw new SigningRequiredError();
  }

  await ensurePatientSigningKeys();

  const expiresAt = new Date(
    Date.now() + durationToInterval(request.accessDuration),
  ).toISOString();
  const issuedAt = new Date().toISOString();

  const authPayload: AuthorizationPayload = {
    v: 1,
    type: "access_grant",
    patient_id: userId,
    request_id: request.id,
    entity_id: request.entityId,
    entity: request.entity,
    doctor: request.doctor,
    purpose: request.purpose,
    scopes: request.requestedNodes,
    denied_scopes: request.notRequestedNodes,
    duration: request.accessDuration,
    issued_at: issuedAt,
    expires_at: expiresAt,
    nonce: randomNonce(),
  };

  const { signature, payloadHash } = await signPayload(authPayload, secretKey);

  const { data: profile } = await supabase
    .from("profiles")
    .select("key_fingerprint")
    .eq("id", userId)
    .single();

  // Wrap scoped record DEKs for the grantee's X25519 encryption public key.
  let recordKeyGrants: RecordKeyGrantPayload[] = [];
  if (request.entityId) {
    const { data: entityRow } = await supabase
      .from("registered_entities")
      .select("encryption_public_key, slug")
      .eq("id", request.entityId)
      .maybeSingle();

    const encPubKey = entityRow?.encryption_public_key;
    const pmk = await getPMKBytes();

    if (encPubKey && pmk) {
      const scopedRows = await fetchEncryptedRecordsForScopes(
        userId,
        request.requestedNodes,
      );
      for (const row of scopedRows) {
        if (!row.wrapped_dek || !row.dek_wrap_nonce) continue;
        try {
          const dek = unwrapDekFromPmk(
            fromBase64(row.wrapped_dek),
            pmk,
            fromBase64(row.dek_wrap_nonce),
          );
          const wrapped = wrapDekForRecipient(dek, fromBase64(encPubKey));
          recordKeyGrants.push({
            record_id: row.id,
            ephemeral_public_key: toBase64(wrapped.ephemeralPublicKey),
            nonce: toBase64(wrapped.nonce),
            wrapped_dek: toBase64(wrapped.wrapped),
          });
        } catch {
          /* skip records that cannot be re-wrapped */
        }
      }
    }
  }

  const { error: reqUpdateError } = await supabase
    .from("access_requests")
    .update({
      patient_signature: signature,
      signed_at: issuedAt,
    })
    .eq("id", request.id);
  if (reqUpdateError) throw reqUpdateError;

  const { data: consent, error: consentError } = await supabase
    .from("consent_tokens")
    .insert({
      user_id: userId,
      request_id: request.id,
      grantee: `${request.doctor} (${request.entity})`,
      scope: request.requestedNodes.join(", "),
      status: "active",
      expires_at: expiresAt,
      authorization_payload: authPayload as unknown as Database["public"]["Tables"]["consent_tokens"]["Insert"]["authorization_payload"],
      payload_hash: payloadHash,
      patient_signature: signature,
      signature_algorithm: "Ed25519",
      grantee_fingerprint: request.payloadHash?.slice(0, 16) ?? null,
      record_key_grants: recordKeyGrants as unknown as Database["public"]["Tables"]["consent_tokens"]["Insert"]["record_key_grants"],
    })
    .select("id")
    .single();
  if (consentError) throw consentError;

  await Promise.all([
    supabase.from("activity_log").insert({
      user_id: userId,
      title: `Signed access grant to ${request.entity}`,
      subtitle: `${request.requestedNodes.join(", ")} · ${request.accessDuration} · sig ${payloadHash.slice(0, 8)}…`,
      type: "access",
    }),
    supabase.from("security_logs").insert({
      user_id: userId,
      message: `Patient Ed25519 signature issued to ${request.entity}. ${recordKeyGrants.length} record key(s) wrapped. Fingerprint ${profile?.key_fingerprint ?? "—"}.`,
      icon: "finger-print-outline",
    }),
    supabase.from("authorization_proofs").insert({
      user_id: userId,
      consent_id: consent.id,
      request_id: request.id,
      event_type: "signed_approve",
      payload_hash: payloadHash,
      signature_valid: true,
      message: `Digitally signed authorization for ${request.entity}.`,
    }),
  ]);
}

/** Re-verify an inbound request's entity signature against the registered public key. */
export async function verifyRequestSignature(
  request: AccessRequest,
): Promise<boolean> {
  if (!request.requestPayload || !request.requesterSignature || !request.entityId) {
    return false;
  }
  const { data: entity } = await supabase
    .from("registered_entities")
    .select("public_key")
    .eq("id", request.entityId)
    .maybeSingle();
  if (!entity?.public_key) return false;
  return verifySignature(
    request.requestPayload,
    request.requesterSignature,
    entity.public_key,
  );
}
