import * as SecureStore from "expo-secure-store";

import {
  bytesToBase64,
  base64ToBytes,
  fingerprintPublicKey,
  generateKeyPair,
  publicKeyFromSecret,
} from "@/lib/crypto";
import { generatePMK, PMK_LEN } from "@/lib/envelope";
import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

const PRIVATE_KEY_ID = "healthnode_ed25519_private_key";
const PMK_KEY_ID = "healthnode_pmk";

export type PatientKeyInfo = {
  publicKeyBase64: string;
  fingerprint: string;
  algorithm: string;
  createdAt: string | null;
};

export async function hasPrivateKey(): Promise<boolean> {
  const stored = await SecureStore.getItemAsync(PRIVATE_KEY_ID);
  return Boolean(stored);
}

export async function getPrivateKeyBytes(): Promise<Uint8Array | null> {
  const stored = await SecureStore.getItemAsync(PRIVATE_KEY_ID);
  if (!stored) return null;
  return base64ToBytes(stored);
}

/** Generate a fresh Ed25519 keypair, persist the private key in SecureStore. */
export async function generateAndStoreKeyPair(): Promise<PatientKeyInfo> {
  const { secretKey, publicKeyBase64, fingerprint } = await generateKeyPair();
  await SecureStore.setItemAsync(PRIVATE_KEY_ID, bytesToBase64(secretKey), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return {
    publicKeyBase64,
    fingerprint,
    algorithm: "Ed25519",
    createdAt: new Date().toISOString(),
  };
}

/** Publish the patient's public key to their profile (callable after signup or rotation). */
export async function publishPublicKey(info: PatientKeyInfo): Promise<void> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("Not signed in.");

  const patch: Database["public"]["Tables"]["profiles"]["Update"] = {
    public_key: info.publicKeyBase64,
    key_fingerprint: info.fingerprint,
    key_algorithm: info.algorithm,
    key_created_at: info.createdAt ?? new Date().toISOString(),
  };

  const { error } = await supabase.from("profiles").update(patch).eq("id", user.id);
  if (error) throw error;
}

/** Rotate keys: new pair on-device, publish new public key, log the event. */
export async function rotatePatientKeys(): Promise<PatientKeyInfo> {
  const info = await generateAndStoreKeyPair();
  await publishPublicKey(info);
  return info;
}

/** Ensure keys exist locally; returns public key info from profile if published. */
export async function fetchPatientKeyInfo(): Promise<PatientKeyInfo | null> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("public_key, key_fingerprint, key_algorithm, key_created_at")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;
  if (!data?.public_key) return null;

  return {
    publicKeyBase64: data.public_key,
    fingerprint: data.key_fingerprint ?? fingerprintPublicKey(data.public_key),
    algorithm: data.key_algorithm ?? "Ed25519",
    createdAt: data.key_created_at,
  };
}

export async function hasPMK(): Promise<boolean> {
  const stored = await SecureStore.getItemAsync(PMK_KEY_ID);
  return Boolean(stored);
}

export async function getPMKBytes(): Promise<Uint8Array | null> {
  const stored = await SecureStore.getItemAsync(PMK_KEY_ID);
  if (!stored) return null;
  const bytes = base64ToBytes(stored);
  if (bytes.length !== PMK_LEN) return null;
  return bytes;
}

/** Generate and persist the Patient Master Key used to wrap record DEKs. */
export async function ensurePMK(): Promise<Uint8Array> {
  const existing = await getPMKBytes();
  if (existing) return existing;
  const pmk = generatePMK();
  await SecureStore.setItemAsync(PMK_KEY_ID, bytesToBase64(pmk), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return pmk;
}

/** Generate keys if missing, then publish public key to profile. Idempotent. */
export async function ensurePatientSigningKeys(): Promise<PatientKeyInfo> {
  const existing = await fetchPatientKeyInfo();
  const hasLocal = await hasPrivateKey();

  if (hasLocal && existing) {
    await ensurePMK();
    return existing;
  }

  if (hasLocal && !existing) {
    const secretKey = await getPrivateKeyBytes();
    if (!secretKey) throw new Error("Signing key storage is corrupted.");
    const publicKey = publicKeyFromSecret(secretKey);
    const publicKeyBase64 = bytesToBase64(publicKey);
    const info: PatientKeyInfo = {
      publicKeyBase64,
      fingerprint: fingerprintPublicKey(publicKeyBase64),
      algorithm: "Ed25519",
      createdAt: new Date().toISOString(),
    };
    await publishPublicKey(info);
    await ensurePMK();
    return info;
  }

  const info = await generateAndStoreKeyPair();
  await publishPublicKey(info);
  await ensurePMK();
  return info;
}

/** Ensure signing keys and PMK exist for E2EE vault operations. */
export async function ensurePatientCrypto(): Promise<void> {
  await ensurePatientSigningKeys();
  await ensurePMK();
}
