import type { Request, Response, NextFunction } from "express";

import {
  sendBadRequest,
  sendUnauthorized,
} from "../utils/secureErrors";
import type { GatekeeperHeaders } from "../types/access";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const HEADER_REQUESTER = "x-requester-id";
const HEADER_PATIENT = "x-patient-id";
const HEADER_SIGNATURE = "x-cryptographic-signature";

function readHeader(req: Request, name: string): string | null {
  const raw = req.headers[name];
  if (typeof raw !== "string" || !raw.trim()) {
    return null;
  }
  return raw.trim();
}

function isPlausibleId(value: string): boolean {
  return UUID_RE.test(value) || /^[a-zA-Z0-9._-]{4,128}$/.test(value);
}

function isPlausibleSignature(value: string): boolean {
  if (value.length < 32 || value.length > 4096) return false;
  return /^[A-Za-z0-9+/=_-]+$/.test(value);
}

/**
 * Gatekeeper Middleware — first line of defense on the access pipeline.
 *
 * Security rationale:
 * - Rejects anonymous or malformed requests before any DB/crypto work (fail fast).
 * - Required headers prove the caller presents itself as a registered requester with
 *   a patient-targeted, signed intent — unsigned traffic never reaches key generation.
 * - Does NOT verify cryptography here; that is isolated in PermissionVerificationService
 *   so crypto failures cannot be confused with transport/header failures.
 */
export function gatekeeperMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const requesterId = readHeader(req, HEADER_REQUESTER);
  const patientId = readHeader(req, HEADER_PATIENT);
  const signature = readHeader(req, HEADER_SIGNATURE);

  if (!requesterId || !patientId || !signature) {
    sendBadRequest(res);
    return;
  }

  if (!isPlausibleId(requesterId) || !isPlausibleId(patientId) || !isPlausibleSignature(signature)) {
    sendBadRequest(res);
    return;
  }

  const gatekeeper: GatekeeperHeaders = {
    requesterId,
    patientId,
    signature,
  };

  req.gatekeeper = gatekeeper;
  next();
}

/**
 * Ensures the JSON body contains a signable permission payload with accessScope.
 * Kept separate from header middleware so parsers run first.
 */
export function requirePermissionBody(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const body = req.body as Record<string, unknown> | undefined;
  if (!body || typeof body !== "object") {
    sendBadRequest(res);
    return;
  }

  const accessScope = body.accessScope as { scopes?: unknown } | undefined;
  if (
    !accessScope ||
    !Array.isArray(accessScope.scopes) ||
    accessScope.scopes.length === 0 ||
    !accessScope.scopes.every((s) => typeof s === "string" && s.length > 0)
  ) {
    sendBadRequest(res);
    return;
  }

  if (typeof body.patient_id !== "string" || typeof body.requester_id !== "string") {
    sendUnauthorized(res);
    return;
  }

  next();
}

export const GATEKEEPER_HEADER_NAMES = {
  requester: HEADER_REQUESTER,
  patient: HEADER_PATIENT,
  signature: HEADER_SIGNATURE,
} as const;
