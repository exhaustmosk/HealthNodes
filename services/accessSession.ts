/**
 * Consent-gated decrypt session — simulates what a grantee would do with
 * record_key_grants issued on approval. Demo entities use deterministic X25519 keys.
 */

import * as FileSystem from "expo-file-system/legacy";

import { base64ToUint8Array, uint8ArrayToBase64 } from "@/lib/base64";
import { formatRecordDate } from "@/lib/format";
import type { Database } from "@/lib/database.types";
import {
  decryptBytes,
  decryptMetadata,
  deriveDemoEntityEncryptionKeyPair,
  fromBase64,
  unwrapDekFromGrant,
  type RecordKeyGrantPayload,
} from "@/lib/envelope";
import { supabase } from "@/lib/supabase";

import { getDocumentSignedUrl } from "./vault";

export type GranteeRecordView = {
  recordId: string;
  title: string;
  subtitle: string;
  provider: string;
  date: string;
  summary: string;
  tags: string[];
  hasDocument: boolean;
  fileName: string | null;
};

export type AccessSessionResult = {
  consentId: string;
  entityName: string;
  entitySlug: string;
  scopes: string[];
  records: GranteeRecordView[];
};

type ConsentRow = Database["public"]["Tables"]["consent_tokens"]["Row"];
type RecordRow = Database["public"]["Tables"]["vault_records"]["Row"];

function parseGrants(row: ConsentRow): RecordKeyGrantPayload[] {
  const raw = row.record_key_grants;
  if (!Array.isArray(raw)) return [];
  return raw as RecordKeyGrantPayload[];
}

/** Decrypt scoped records using the grantee's demo private key (Phase B demo). */
export async function openGranteeAccessSession(
  consentId: string,
): Promise<AccessSessionResult> {
  const { data: consent, error: consentError } = await supabase
    .from("consent_tokens")
    .select("*")
    .eq("id", consentId)
    .maybeSingle();
  if (consentError) throw consentError;
  if (!consent) throw new Error("Consent token not found.");
  if (consent.status !== "active") throw new Error("This authorization is no longer active.");

  const grants = parseGrants(consent as ConsentRow);
  if (grants.length === 0) {
    throw new Error("No record keys were issued with this consent.");
  }

  let entitySlug = "unknown";
  let entityName = consent.grantee;

  if (consent.request_id) {
    const { data: req } = await supabase
      .from("access_requests")
      .select("entity_id, entity")
      .eq("id", consent.request_id)
      .maybeSingle();
    if (req?.entity) entityName = req.entity;
    if (req?.entity_id) {
      const { data: ent } = await supabase
        .from("registered_entities")
        .select("slug, name")
        .eq("id", req.entity_id)
        .maybeSingle();
      if (ent?.slug) entitySlug = ent.slug;
      if (ent?.name) entityName = ent.name;
    }
  }

  const { secretKey } = deriveDemoEntityEncryptionKeyPair(entitySlug);
  const recordIds = grants.map((g) => g.record_id);

  const { data: rows, error: recError } = await supabase
    .from("vault_records")
    .select("*")
    .in("id", recordIds);
  if (recError) throw recError;

  const rowById = new Map((rows ?? []).map((r) => [r.id, r as RecordRow]));
  const records: GranteeRecordView[] = [];

  for (const grant of grants) {
    const row = rowById.get(grant.record_id);
    if (!row?.encrypted_metadata || !row.metadata_nonce) continue;

    try {
      const dek = unwrapDekFromGrant(
        fromBase64(grant.wrapped_dek),
        fromBase64(grant.nonce),
        fromBase64(grant.ephemeral_public_key),
        secretKey,
      );
      const meta = decryptMetadata(
        fromBase64(row.encrypted_metadata),
        dek,
        fromBase64(row.metadata_nonce),
      );
      records.push({
        recordId: row.id,
        title: meta.title,
        subtitle: meta.subtitle,
        provider: meta.provider,
        date: formatRecordDate(meta.record_date ?? row.record_date),
        summary: meta.summary,
        tags: meta.tags,
        hasDocument: Boolean(row.storage_path),
        fileName: meta.file_name ?? row.file_name,
      });
    } catch {
      /* skip undecryptable grants */
    }
  }

  await supabase.from("authorization_proofs").insert({
    user_id: consent.user_id,
    consent_id: consentId,
    event_type: "grantee_session",
    message: `Grantee access session opened for ${entityName} (${records.length} records).`,
  });

  await supabase.from("security_logs").insert({
    user_id: consent.user_id,
    message: `Consent session: ${entityName} decrypted ${records.length} scoped record(s).`,
    icon: "key-outline",
  });

  const scopes =
    (consent.authorization_payload as { scopes?: string[] } | null)?.scopes ??
    consent.scope.split(",").map((s) => s.trim());

  return {
    consentId,
    entityName,
    entitySlug,
    scopes,
    records,
  };
}

/** Download and decrypt a single record document using a grantee-wrapped DEK. */
export async function downloadGranteeDocument(
  consentId: string,
  recordId: string,
): Promise<{ uri: string; mimeType: string; fileName: string }> {
  const { data: consent, error: consentError } = await supabase
    .from("consent_tokens")
    .select("*")
    .eq("id", consentId)
    .maybeSingle();
  if (consentError) throw consentError;
  if (!consent || consent.status !== "active") throw new Error("Authorization inactive.");

  const grant = parseGrants(consent as ConsentRow).find((g) => g.record_id === recordId);
  if (!grant) throw new Error("No key grant for this record.");

  let entitySlug = "unknown";
  if (consent.request_id) {
    const { data: req } = await supabase
      .from("access_requests")
      .select("entity_id")
      .eq("id", consent.request_id)
      .maybeSingle();
    if (req?.entity_id) {
      const { data: ent } = await supabase
        .from("registered_entities")
        .select("slug")
        .eq("id", req.entity_id)
        .maybeSingle();
      if (ent?.slug) entitySlug = ent.slug;
    }
  }

  const { data: row, error: rowError } = await supabase
    .from("vault_records")
    .select("*")
    .eq("id", recordId)
    .maybeSingle();
  if (rowError) throw rowError;
  if (!row?.storage_path || !row.file_nonce) throw new Error("Record has no encrypted document.");

  const { secretKey } = deriveDemoEntityEncryptionKeyPair(entitySlug);
  const dek = unwrapDekFromGrant(
    fromBase64(grant.wrapped_dek),
    fromBase64(grant.nonce),
    fromBase64(grant.ephemeral_public_key),
    secretKey,
  );

  const url = await getDocumentSignedUrl(row.storage_path);
  const fileName = row.file_name ?? "document";
  const target = FileSystem.cacheDirectory + "grantee-" + fileName.replace(/[^\w.\-]+/g, "_");
  const { uri } = await FileSystem.downloadAsync(url, target);
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const ciphertext = base64ToUint8Array(base64);
  const plaintext = decryptBytes(ciphertext, dek, fromBase64(row.file_nonce));

  const outUri = FileSystem.cacheDirectory + "grantee-dec-" + fileName.replace(/[^\w.\-]+/g, "_");
  await FileSystem.writeAsStringAsync(outUri, uint8ArrayToBase64(plaintext), {
    encoding: FileSystem.EncodingType.Base64,
  });

  return {
    uri: outUri,
    mimeType: row.mime_type ?? "application/octet-stream",
    fileName,
  };
}
