import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { PatientSigningKey, SignatureAlgorithm } from "../types/access";

const VALID_ALGORITHMS: SignatureAlgorithm[] = ["Ed25519", "RSA-SHA256", "ECDSA-secp256k1"];

function normalizeAlgorithm(raw: string | null | undefined): SignatureAlgorithm {
  const upper = (raw ?? "Ed25519").toUpperCase();
  if (upper === "ED25519") return "Ed25519";
  if (upper.includes("RSA")) return "RSA-SHA256";
  if (upper.includes("SECP256") || upper.includes("ECDSA")) return "ECDSA-secp256k1";
  return "Ed25519";
}

/**
 * Fetches the patient's published signing public key from Supabase profiles.
 * Keys are written by the mobile app during patient onboarding (see services/keys.ts).
 */
export class PatientKeyRepository {
  private client: SupabaseClient | null;

  /** Dev/test fallback when Supabase is not configured. */
  private memoryStore = new Map<string, PatientSigningKey>();

  constructor(supabaseUrl?: string, serviceRoleKey?: string) {
    if (supabaseUrl && serviceRoleKey) {
      this.client = createClient(supabaseUrl, serviceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
    } else {
      this.client = null;
    }
  }

  /** Register a key in the in-memory store (tests / local dev only). */
  registerDevKey(record: PatientSigningKey): void {
    this.memoryStore.set(record.patientId, record);
  }

  async fetchPatientSigningKey(patientId: string): Promise<PatientSigningKey | null> {
    if (this.client) {
      const { data, error } = await this.client
        .from("profiles")
        .select("id, public_key, key_algorithm, key_fingerprint")
        .eq("id", patientId)
        .maybeSingle();

      if (error || !data?.public_key) {
        return this.memoryStore.get(patientId) ?? null;
      }

      const algorithm = normalizeAlgorithm(data.key_algorithm);
      if (!VALID_ALGORITHMS.includes(algorithm)) {
        return null;
      }

      return {
        patientId: data.id,
        publicKey: data.public_key,
        algorithm,
        fingerprint: data.key_fingerprint ?? null,
      };
    }

    return this.memoryStore.get(patientId) ?? null;
  }
}
