import { createPublicKey, createVerify, verify as cryptoVerify } from "crypto";
import * as ed from "@noble/ed25519";

import type { PatientSigningKey, PermissionPayload, SignatureAlgorithm } from "../types/access";
import { canonicalMessageBytes } from "../utils/canonicalJson";

function base64ToBuffer(b64: string): Buffer {
  return Buffer.from(b64, "base64");
}

function decodeEd25519PublicKey(publicKeyB64: string): Buffer {
  const raw = base64ToBuffer(publicKeyB64);
  if (raw.length !== 32) {
    throw new Error("invalid_ed25519_key_length");
  }
  // SPKI wrapper for Node crypto.verify('ed25519', ...)
  const prefix = Buffer.from("302a300506032b6570032100", "hex");
  return Buffer.concat([prefix, raw]);
}

function decodeEd25519Signature(signatureB64: string): Buffer {
  const sig = base64ToBuffer(signatureB64);
  if (sig.length !== 64) {
    throw new Error("invalid_ed25519_sig_length");
  }
  return sig;
}

function verifyEd25519(message: Buffer, signatureB64: string, publicKeyB64: string): boolean {
  try {
    // Primary path: @noble/ed25519 — identical to the React Native patient app.
    const messageBytes = new Uint8Array(message);
    const signature = base64ToBuffer(signatureB64);
    const publicKey = base64ToBuffer(publicKeyB64);
    if (publicKey.length === 32 && signature.length === 64) {
      return ed.verify(signature, messageBytes, publicKey);
    }
  } catch {
    /* fall through to Node crypto */
  }

  try {
    const keyObject = createPublicKey({
      key: decodeEd25519PublicKey(publicKeyB64),
      format: "der",
      type: "spki",
    });
    return cryptoVerify(
      null,
      message,
      keyObject,
      decodeEd25519Signature(signatureB64),
    );
  } catch {
    return false;
  }
}

function verifyRsaSha256(message: Buffer, signatureB64: string, publicKeyPemOrB64: string): boolean {
  try {
    let keyMaterial = publicKeyPemOrB64;
    if (!keyMaterial.includes("BEGIN PUBLIC KEY")) {
      keyMaterial = `-----BEGIN PUBLIC KEY-----\n${publicKeyPemOrB64}\n-----END PUBLIC KEY-----`;
    }
    const keyObject = createPublicKey(keyMaterial);
    const verifier = createVerify("RSA-SHA256");
    verifier.update(message);
    verifier.end();
    return verifier.verify(keyObject, base64ToBuffer(signatureB64));
  } catch {
    return false;
  }
}

function verifyEcdsaSecp256k1(
  message: Buffer,
  signatureB64: string,
  publicKeyPemOrB64: string,
): boolean {
  try {
    let keyMaterial = publicKeyPemOrB64;
    if (!keyMaterial.includes("BEGIN PUBLIC KEY")) {
      keyMaterial = `-----BEGIN PUBLIC KEY-----\n${publicKeyPemOrB64}\n-----END PUBLIC KEY-----`;
    }
    const keyObject = createPublicKey({ key: keyMaterial, format: "pem", type: "spki" });
    const verifier = createVerify("SHA256");
    verifier.update(message);
    verifier.end();
    return verifier.verify({ key: keyObject, dsaEncoding: "ieee-p1363" }, base64ToBuffer(signatureB64));
  } catch {
    return false;
  }
}

function verifyByAlgorithm(
  algorithm: SignatureAlgorithm,
  message: Buffer,
  signatureB64: string,
  publicKey: string,
): boolean {
  switch (algorithm) {
    case "Ed25519":
      return verifyEd25519(message, signatureB64, publicKey);
    case "RSA-SHA256":
      return verifyRsaSha256(message, signatureB64, publicKey);
    case "ECDSA-secp256k1":
      return verifyEcdsaSecp256k1(message, signatureB64, publicKey);
    default:
      return false;
  }
}

export type VerificationResult =
  | { ok: true; payload: PermissionPayload; patientKey: PatientSigningKey }
  | { ok: false; reason: "missing_key" | "invalid_payload" | "identity_mismatch" | "expired" | "bad_signature" };

/**
 * Cryptographic Permission Verification Layer
 * -------------------------------------------
 * 1. Reconstruct the signed message from the permission payload (canonical JSON).
 * 2. Load the patient's public key — never trust keys supplied by the requester.
 * 3. Verify the detached signature using the algorithm registered on the patient profile.
 * 4. Enforce payload ↔ header identity binding and expiry.
 */
export class PermissionVerificationService {
  verify(params: {
    headers: { requesterId: string; patientId: string; signature: string };
    payload: PermissionPayload;
    patientKey: PatientSigningKey;
  }): VerificationResult {
    const { headers, payload, patientKey } = params;

    if (!payload?.accessScope?.scopes?.length) {
      return { ok: false, reason: "invalid_payload" };
    }

    // Bind headers to signed payload — prevents signature replay across patients/requesters.
    if (payload.patient_id !== headers.patientId) {
      return { ok: false, reason: "identity_mismatch" };
    }
    if (payload.requester_id !== headers.requesterId) {
      return { ok: false, reason: "identity_mismatch" };
    }

    if (payload.expires_at) {
      const expiresMs = Date.parse(payload.expires_at);
      if (!Number.isNaN(expiresMs) && Date.now() > expiresMs) {
        return { ok: false, reason: "expired" };
      }
    }

    const message = canonicalMessageBytes(payload);
    const valid = verifyByAlgorithm(
      patientKey.algorithm,
      message,
      headers.signature,
      patientKey.publicKey,
    );

    if (!valid) {
      return { ok: false, reason: "bad_signature" };
    }

    return { ok: true, payload, patientKey };
  }
}

export const permissionVerificationService = new PermissionVerificationService();
