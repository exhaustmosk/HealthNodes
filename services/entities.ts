import { deriveDemoEntityKeyPair } from "@/lib/crypto";
import {
  deriveDemoEntityEncryptionKeyPair,
  encryptionKeyFingerprint,
} from "@/lib/envelope";
import type { Database } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

export type RegisteredEntity = {
  id: string;
  slug: string;
  name: string;
  entityType: "hospital" | "pharmacy" | "laboratory" | "insurer";
  publicKey: string;
  keyFingerprint: string;
  encryptionPublicKey: string | null;
  encryptionKeyFingerprint: string | null;
  verified: boolean;
};

type EntityRow = Database["public"]["Tables"]["registered_entities"]["Row"];

/** Demo entity templates mapped to request simulator entries. */
export const ENTITY_TEMPLATES: {
  slug: string;
  name: string;
  entityType: RegisteredEntity["entityType"];
  doctor: string;
  department: string;
  purpose: string;
  duration: string;
}[] = [
  {
    slug: "apollo-hospital",
    name: "Apollo Hospital",
    entityType: "hospital",
    doctor: "Dr. Abhishek Ranjan",
    department: "Cardiology",
    purpose: "Cardiology Consultation",
    duration: "24 Hours",
  },
  {
    slug: "apponimed-pharmacy",
    name: "Apponimed Pharmacy",
    entityType: "pharmacy",
    doctor: "Pharmacy Verification",
    department: "Medication Safety",
    purpose: "Prescription Verification",
    duration: "1 Hour",
  },
  {
    slug: "star-health",
    name: "Star Health Insurance",
    entityType: "insurer",
    doctor: "Claims Desk",
    department: "Underwriting",
    purpose: "Claim Assessment",
    duration: "72 Hours",
  },
  {
    slug: "city-general",
    name: "City General Hospital",
    entityType: "hospital",
    doctor: "Dr. Kavitha Menon",
    department: "General Medicine",
    purpose: "Pre-admission Review",
    duration: "48 Hours",
  },
  {
    slug: "medlab-diagnostics",
    name: "MedLab Diagnostics",
    entityType: "laboratory",
    doctor: "Lab Coordinator",
    department: "Pathology",
    purpose: "Test Result Sharing",
    duration: "12 Hours",
  },
];

function mapEntity(row: EntityRow): RegisteredEntity {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    entityType: row.entity_type as RegisteredEntity["entityType"],
    publicKey: row.public_key,
    keyFingerprint: row.key_fingerprint,
    encryptionPublicKey: row.encryption_public_key,
    encryptionKeyFingerprint: row.encryption_key_fingerprint,
    verified: row.verified,
  };
}

/** Upsert demo registered entities with deterministic public keys. Idempotent. */
export async function ensureRegisteredEntities(): Promise<void> {
  for (const tmpl of ENTITY_TEMPLATES) {
    const { publicKeyBase64, fingerprint } = await deriveDemoEntityKeyPair(tmpl.slug);
    const enc = deriveDemoEntityEncryptionKeyPair(tmpl.slug);
    const { error } = await supabase.from("registered_entities").upsert(
      {
        slug: tmpl.slug,
        name: tmpl.name,
        entity_type: tmpl.entityType,
        public_key: publicKeyBase64,
        key_fingerprint: fingerprint,
        key_algorithm: "Ed25519",
        verified: true,
        encryption_public_key: enc.publicKeyBase64,
        encryption_key_fingerprint: encryptionKeyFingerprint(enc.publicKeyBase64),
      },
      { onConflict: "slug" },
    );
    if (error) throw error;
  }
}

export async function fetchEntityBySlug(slug: string): Promise<RegisteredEntity | null> {
  const { data, error } = await supabase
    .from("registered_entities")
    .select("*")
    .eq("slug", slug)
    .maybeSingle();
  if (error) throw error;
  return data ? mapEntity(data as EntityRow) : null;
}

export async function fetchRegisteredEntities(): Promise<RegisteredEntity[]> {
  const { data, error } = await supabase
    .from("registered_entities")
    .select("*")
    .order("name", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((row) => mapEntity(row as EntityRow));
}
