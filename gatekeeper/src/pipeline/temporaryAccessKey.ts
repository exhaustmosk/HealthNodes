import { randomBytes, createHash } from "crypto";

import type { PermissionPayload, TemporaryAccessKey } from "../types/access";

const DEFAULT_TTL_SECONDS = 900;

export type { AiSecurityCheckResult } from "../services/aiSecurityChecks";
export { runAiSecurityChecks } from "../services/aiSecurityChecks";

/**
 * Pipeline stage 2 — Temporary Key Generation.
 *
 * After cryptographic permission verification succeeds, this produces a
 * short-lived access handle. The real implementation would:
 *   - Re-wrap per-record DEKs for the requester's X25519 public key
 *   - Persist an auditable grant row (consent_tokens / access_sessions)
 *   - Return only opaque handles — never raw PMKs or DEKs in the response
 *
 * Next stage in the full pipeline: AI Security Checks → Re-locking.
 */
export function generateTemporaryAccessKey(params: {
  patientId: string;
  requesterId: string;
  permission: PermissionPayload;
  ttlSeconds?: number;
}): TemporaryAccessKey {
  const ttl = params.ttlSeconds ?? DEFAULT_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  const keyId = randomBytes(16).toString("hex");
  const tokenMaterial = `${params.patientId}:${params.requesterId}:${keyId}:${expiresAt}`;
  const token = createHash("sha256").update(tokenMaterial).digest("base64url");

  return {
    keyId,
    token,
    patientId: params.patientId,
    requesterId: params.requesterId,
    scopes: params.permission.accessScope.scopes,
    expiresAt,
    pipelineStage: "ai_security_checks",
  };
}
