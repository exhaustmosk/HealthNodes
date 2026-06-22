/**
 * Ed25519 signing primitives for patient-owned access authorization.
 * Uses @noble/ed25519 (RFC 8032) with SHA-256 payload hashing.
 *
 * React Native has no Web Crypto `subtle`, so we use noble's synchronous
 * sign/verify/keygen path backed by @noble/hashes (not keygenAsync/signAsync).
 */

import "react-native-get-random-values";

import * as ed from "@noble/ed25519";
import { sha256, sha512 } from "@noble/hashes/sha2.js";

import { base64ToUint8Array, uint8ArrayToBase64 } from "@/lib/base64";

ed.hashes.sha512 = sha512;

export const SIGNATURE_ALGORITHM = "Ed25519" as const;
export const PAYLOAD_VERSION = 1 as const;

export type AccessRequestPayload = {
  v: typeof PAYLOAD_VERSION;
  type: "access_request";
  patient_id: string;
  request_id: string;
  entity_id: string;
  entity: string;
  doctor: string;
  department: string;
  purpose: string;
  scopes: string[];
  denied_scopes: string[];
  duration: string;
  requested_at: string;
  nonce: string;
};

export type AuthorizationPayload = {
  v: typeof PAYLOAD_VERSION;
  type: "access_grant";
  patient_id: string;
  request_id: string;
  entity_id: string | null;
  entity: string;
  doctor: string;
  purpose: string;
  scopes: string[];
  denied_scopes: string[];
  duration: string;
  issued_at: string;
  expires_at: string;
  nonce: string;
};

/** Deterministic JSON with sorted keys — both signer and verifier must use this. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(",")}}`;
}

export function hashPayload(payload: unknown): string {
  const bytes = new TextEncoder().encode(canonicalJson(payload));
  return bytesToHex(sha256(bytes));
}

export function bytesToBase64(bytes: Uint8Array): string {
  return uint8ArrayToBase64(bytes);
}

export function base64ToBytes(base64: string): Uint8Array {
  return base64ToUint8Array(base64);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function fingerprintPublicKey(publicKeyBase64: string): string {
  const bytes = base64ToBytes(publicKeyBase64);
  return bytesToHex(sha256(bytes)).slice(0, 16);
}

export function randomNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function randomUUID(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytesToHex(bytes);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export async function generateKeyPair(): Promise<{
  secretKey: Uint8Array;
  publicKey: Uint8Array;
  publicKeyBase64: string;
  fingerprint: string;
}> {
  const { secretKey, publicKey } = ed.keygen();
  const publicKeyBase64 = bytesToBase64(publicKey);
  return {
    secretKey,
    publicKey,
    publicKeyBase64,
    fingerprint: fingerprintPublicKey(publicKeyBase64),
  };
}

export async function signPayload(
  payload: AccessRequestPayload | AuthorizationPayload,
  secretKey: Uint8Array,
): Promise<{ signature: string; payloadHash: string }> {
  const canonical = canonicalJson(payload);
  const message = new TextEncoder().encode(canonical);
  const signatureBytes = ed.sign(message, secretKey);
  return {
    signature: bytesToBase64(signatureBytes),
    payloadHash: hashPayload(payload),
  };
}

export async function verifySignature(
  payload: AccessRequestPayload | AuthorizationPayload,
  signatureBase64: string,
  publicKeyBase64: string,
): Promise<boolean> {
  try {
    const message = new TextEncoder().encode(canonicalJson(payload));
    const signature = base64ToBytes(signatureBase64);
    const publicKey = base64ToBytes(publicKeyBase64);
    return ed.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

/**
 * Demo-only: derive a deterministic Ed25519 keypair for simulated entity requests.
 * Real entities hold their own private keys and submit signed requests via API.
 */
export function publicKeyFromSecret(secretKey: Uint8Array): Uint8Array {
  return ed.getPublicKey(secretKey);
}

export async function deriveDemoEntityKeyPair(slug: string): Promise<{
  secretKey: Uint8Array;
  publicKeyBase64: string;
  fingerprint: string;
}> {
  const seed = sha256(new TextEncoder().encode(`healthnode-demo-entity-v1:${slug}`));
  const publicKey = ed.getPublicKey(seed);
  const publicKeyBase64 = bytesToBase64(publicKey);
  return {
    secretKey: seed,
    publicKeyBase64,
    fingerprint: fingerprintPublicKey(publicKeyBase64),
  };
}
