/**
 * XChaCha20-Poly1305 envelope encryption for vault records.
 * Uses @noble/ciphers sync APIs (React Native has no Web Crypto subtle).
 */

import "react-native-get-random-values";

import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";

import { base64ToBytes, bytesToBase64 } from "@/lib/crypto";

export const ENCRYPTION_VERSION = 1 as const;
export const NONCE_LEN = 24;
export const DEK_LEN = 32;
export const PMK_LEN = 32;

const DEK_WRAP_INFO = new TextEncoder().encode("healthnode-dek-wrap-v1");

export type RecordMetadataPayload = {
  title: string;
  subtitle: string;
  provider: string;
  record_date: string | null;
  tags: string[];
  summary: string;
  file_name?: string;
  mime_type?: string;
};

export type RecordKeyGrantPayload = {
  record_id: string;
  ephemeral_public_key: string;
  nonce: string;
  wrapped_dek: string;
};

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

export function generateDEK(): Uint8Array {
  return randomBytes(DEK_LEN);
}

export function generatePMK(): Uint8Array {
  return randomBytes(PMK_LEN);
}

export function encryptBytes(
  plaintext: Uint8Array,
  key: Uint8Array,
): { ciphertext: Uint8Array; nonce: Uint8Array } {
  const nonce = randomBytes(NONCE_LEN);
  const cipher = xchacha20poly1305(key, nonce);
  return { ciphertext: cipher.encrypt(plaintext), nonce };
}

export function decryptBytes(
  ciphertext: Uint8Array,
  key: Uint8Array,
  nonce: Uint8Array,
): Uint8Array {
  const cipher = xchacha20poly1305(key, nonce);
  return cipher.decrypt(ciphertext);
}

export function wrapDekForPmk(
  dek: Uint8Array,
  pmk: Uint8Array,
): { wrapped: Uint8Array; nonce: Uint8Array } {
  const { ciphertext, nonce } = encryptBytes(dek, pmk);
  return { wrapped: ciphertext, nonce };
}

export function unwrapDekFromPmk(
  wrapped: Uint8Array,
  pmk: Uint8Array,
  nonce: Uint8Array,
): Uint8Array {
  return decryptBytes(wrapped, pmk, nonce);
}

export function encryptMetadata(
  meta: RecordMetadataPayload,
  dek: Uint8Array,
): { ciphertext: Uint8Array; nonce: Uint8Array } {
  const plaintext = new TextEncoder().encode(JSON.stringify(meta));
  return encryptBytes(plaintext, dek);
}

export function decryptMetadata(
  ciphertext: Uint8Array,
  dek: Uint8Array,
  nonce: Uint8Array,
): RecordMetadataPayload {
  const bytes = decryptBytes(ciphertext, dek, nonce);
  return JSON.parse(new TextDecoder().decode(bytes)) as RecordMetadataPayload;
}

/** ECDH + HKDF + XChaCha20 wrap of a record DEK for a grantee's X25519 public key. */
export function wrapDekForRecipient(
  dek: Uint8Array,
  recipientPublicKey: Uint8Array,
): { wrapped: Uint8Array; nonce: Uint8Array; ephemeralPublicKey: Uint8Array } {
  const ephemeralPrivate = randomBytes(32);
  const ephemeralPublicKey = x25519.getPublicKey(ephemeralPrivate);
  const shared = x25519.getSharedSecret(ephemeralPrivate, recipientPublicKey);
  const wrapKey = hkdf(sha256, shared, undefined, DEK_WRAP_INFO, DEK_LEN);
  const { ciphertext, nonce } = encryptBytes(dek, wrapKey);
  return { wrapped: ciphertext, nonce, ephemeralPublicKey };
}

/** Unwrap a grantee-wrapped DEK using the entity's X25519 private key. */
export function unwrapDekFromGrant(
  wrapped: Uint8Array,
  nonce: Uint8Array,
  ephemeralPublicKey: Uint8Array,
  recipientPrivateKey: Uint8Array,
): Uint8Array {
  const shared = x25519.getSharedSecret(recipientPrivateKey, ephemeralPublicKey);
  const wrapKey = hkdf(sha256, shared, undefined, DEK_WRAP_INFO, DEK_LEN);
  return decryptBytes(wrapped, wrapKey, nonce);
}

/** Demo-only: deterministic X25519 keypair for simulated entity decryption. */
export function deriveDemoEntityEncryptionKeyPair(slug: string): {
  secretKey: Uint8Array;
  publicKeyBase64: string;
  fingerprint: string;
} {
  const seed = sha256(new TextEncoder().encode(`healthnode-demo-entity-x25519-v1:${slug}`));
  const publicKey = x25519.getPublicKey(seed);
  const publicKeyBase64 = bytesToBase64(publicKey);
  return {
    secretKey: seed,
    publicKeyBase64,
    fingerprint: bytesToBase64(sha256(publicKey)).slice(0, 16),
  };
}

export function encryptionKeyFingerprint(publicKeyBase64: string): string {
  return bytesToBase64(sha256(base64ToBytes(publicKeyBase64))).slice(0, 16);
}

export function toBase64(bytes: Uint8Array): string {
  return bytesToBase64(bytes);
}

export function fromBase64(base64: string): Uint8Array {
  return base64ToBytes(base64);
}
