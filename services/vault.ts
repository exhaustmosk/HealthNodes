import type { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";

import { base64ToUint8Array, uint8ArrayToBase64 } from "@/lib/base64";
import { formatRecordDate } from "@/lib/format";
import type { Database, VaultRecordStatus } from "@/lib/database.types";
import {
  decryptBytes,
  decryptMetadata,
  ENCRYPTION_VERSION,
  encryptBytes,
  encryptMetadata,
  fromBase64,
  generateDEK,
  toBase64,
  unwrapDekFromPmk,
  wrapDekForPmk,
  type RecordMetadataPayload,
} from "@/lib/envelope";
import type { VaultAttachment, VaultCategory, VaultRecord } from "@/lib/models";
import { supabase } from "@/lib/supabase";

import { ensurePMK, getPMKBytes } from "./keys";

type CategoryRow = Database["public"]["Tables"]["vault_categories"]["Row"];
type RecordRow = Database["public"]["Tables"]["vault_records"]["Row"];
type IoniconName = keyof typeof Ionicons.glyphMap;

/** Private bucket that holds every patient's original documents (ciphertext at rest). */
export const VAULT_BUCKET = "vault-documents";

const PLACEHOLDER_TITLE = "Encrypted record";

function mapAttachment(row: RecordRow, meta?: RecordMetadataPayload): VaultAttachment | null {
  if (!row.storage_path) return null;
  return {
    storagePath: row.storage_path,
    fileName: meta?.file_name ?? row.file_name ?? "document",
    mimeType: meta?.mime_type ?? row.mime_type ?? "application/octet-stream",
    fileSize: row.file_size ?? null,
  };
}

function isEncryptedRow(row: RecordRow): boolean {
  return (row.encryption_version ?? 0) >= ENCRYPTION_VERSION;
}

async function decryptRecordRow(row: RecordRow): Promise<VaultRecord> {
  if (!isEncryptedRow(row)) {
    return mapRecordPlain(row);
  }

  const pmk = await getPMKBytes();
  if (!pmk || !row.wrapped_dek || !row.dek_wrap_nonce || !row.encrypted_metadata || !row.metadata_nonce) {
    return mapRecordLocked(row);
  }

  try {
    const dek = unwrapDekFromPmk(
      fromBase64(row.wrapped_dek),
      pmk,
      fromBase64(row.dek_wrap_nonce),
    );
    const meta = decryptMetadata(
      fromBase64(row.encrypted_metadata),
      dek,
      fromBase64(row.metadata_nonce),
    );
    return {
      id: row.id,
      categoryId: row.category_id,
      title: meta.title,
      subtitle: meta.subtitle,
      date: formatRecordDate(meta.record_date ?? row.record_date),
      provider: meta.provider,
      status: row.status,
      encrypted: true,
      tags: meta.tags,
      summary: meta.summary,
      attachment: mapAttachment(row, meta),
      encryptionVersion: row.encryption_version ?? ENCRYPTION_VERSION,
      fileNonce: row.file_nonce,
      wrappedDek: row.wrapped_dek,
      dekWrapNonce: row.dek_wrap_nonce,
    };
  } catch {
    return mapRecordLocked(row);
  }
}

function mapRecordPlain(row: RecordRow): VaultRecord {
  return {
    id: row.id,
    categoryId: row.category_id,
    title: row.title,
    subtitle: row.subtitle,
    date: formatRecordDate(row.record_date),
    provider: row.provider,
    status: row.status,
    encrypted: row.encrypted,
    tags: row.tags ?? [],
    summary: row.summary,
    attachment: mapAttachment(row),
    encryptionVersion: row.encryption_version ?? 0,
    fileNonce: row.file_nonce,
    wrappedDek: row.wrapped_dek,
    dekWrapNonce: row.dek_wrap_nonce,
  };
}

function mapRecordLocked(row: RecordRow): VaultRecord {
  return {
    id: row.id,
    categoryId: row.category_id,
    title: PLACEHOLDER_TITLE,
    subtitle: "Unlock with your vault key on this device",
    date: formatRecordDate(row.record_date),
    provider: "—",
    status: row.status,
    encrypted: true,
    tags: [],
    summary: "Metadata is encrypted. Your Patient Master Key is required to decrypt.",
    attachment: row.storage_path
      ? {
          storagePath: row.storage_path,
          fileName: row.file_name ?? "document",
          mimeType: row.mime_type ?? "application/octet-stream",
          fileSize: row.file_size ?? null,
        }
      : null,
    encryptionVersion: row.encryption_version ?? ENCRYPTION_VERSION,
    fileNonce: row.file_nonce,
    wrappedDek: row.wrapped_dek,
    dekWrapNonce: row.dek_wrap_nonce,
  };
}

/** Fetch categories and records, decrypting E2EE envelopes client-side. */
export async function fetchVaultCategories(): Promise<VaultCategory[]> {
  await ensurePMK().catch(() => {
    /* PMK may not exist on first load before seed completes */
  });

  const { data: categories, error: catError } = await supabase
    .from("vault_categories")
    .select("*")
    .order("sort_order", { ascending: true });

  if (catError) throw catError;

  const { data: records, error: recError } = await supabase
    .from("vault_records")
    .select("*");

  if (recError) throw recError;

  const decryptedRecords = await Promise.all(
    (records ?? []).map((row) => decryptRecordRow(row as RecordRow)),
  );

  const byCategory = new Map<string, VaultRecord[]>();
  for (const record of decryptedRecords) {
    const list = byCategory.get(record.categoryId) ?? [];
    list.push(record);
    byCategory.set(record.categoryId, list);
  }

  return (categories ?? []).map((cat) => {
    const catRecords = [...(byCategory.get(cat.id) ?? [])].sort((a, b) =>
      b.date.localeCompare(a.date),
    );
    return {
      id: cat.id,
      slug: cat.slug,
      label: cat.label,
      icon: cat.icon as IoniconName,
      description: cat.description,
      records: catRecords,
    };
  });
}

export type PickedFile = {
  uri: string;
  name: string;
  mimeType: string;
};

/** Upload ciphertext to the private vault bucket. */
async function uploadCiphertext(
  userId: string,
  fileName: string,
  mimeType: string,
  ciphertext: Uint8Array,
): Promise<VaultAttachment> {
  const safeName = fileName.replace(/[^\w.\-]+/g, "_").slice(-80) || "document";
  const storagePath = `${userId}/${Date.now()}-${safeName}.enc`;

  const { error } = await supabase.storage
    .from(VAULT_BUCKET)
    .upload(storagePath, ciphertext, {
      contentType: "application/octet-stream",
      upsert: false,
    });

  if (error) throw error;

  return {
    storagePath,
    fileName,
    mimeType,
    fileSize: ciphertext.byteLength,
  };
}

/**
 * Encrypt and upload the patient's original document. Returns attachment metadata
 * and the file nonce needed to decrypt after download.
 */
export async function uploadVaultDocument(
  userId: string,
  file: PickedFile,
  dek: Uint8Array,
): Promise<{ attachment: VaultAttachment; fileNonce: string }> {
  const base64 = await FileSystem.readAsStringAsync(file.uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);
  const { ciphertext, nonce } = encryptBytes(bytes, dek);
  const attachment = await uploadCiphertext(
    userId,
    file.name,
    file.mimeType || "application/octet-stream",
    ciphertext,
  );
  return { attachment, fileNonce: toBase64(nonce) };
}

/** Mint a short-lived signed URL for the stored blob (ciphertext for E2EE records). */
export async function getDocumentSignedUrl(
  storagePath: string,
  expiresInSeconds = 120,
): Promise<string> {
  const { data, error } = await supabase.storage
    .from(VAULT_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds);
  if (error) throw error;
  if (!data?.signedUrl) throw new Error("Could not create a secure link.");
  return data.signedUrl;
}

/** Download and decrypt a record's attached document for viewing or sharing. */
export async function downloadDecryptedDocument(
  record: VaultRecord,
): Promise<{ uri: string; mimeType: string; fileName: string }> {
  const attachment = record.attachment;
  if (!attachment) throw new Error("No document attached to this record.");

  const url = await getDocumentSignedUrl(attachment.storagePath);
  const target = FileSystem.cacheDirectory + attachment.fileName.replace(/[^\w.\-]+/g, "_");
  const { uri } = await FileSystem.downloadAsync(url, target);
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const blob = base64ToUint8Array(base64);

  if ((record.encryptionVersion ?? 0) < ENCRYPTION_VERSION) {
    const outUri = FileSystem.cacheDirectory + "dec-" + attachment.fileName.replace(/[^\w.\-]+/g, "_");
    await FileSystem.writeAsStringAsync(outUri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { uri: outUri, mimeType: attachment.mimeType, fileName: attachment.fileName };
  }

  const pmk = await getPMKBytes();
  if (!pmk || !record.wrappedDek || !record.dekWrapNonce || !record.fileNonce) {
    throw new Error("Vault key unavailable — cannot decrypt this document on this device.");
  }

  const dek = unwrapDekFromPmk(
    fromBase64(record.wrappedDek),
    pmk,
    fromBase64(record.dekWrapNonce),
  );
  const plaintext = decryptBytes(blob, dek, fromBase64(record.fileNonce));
  const outUri = FileSystem.cacheDirectory + "dec-" + attachment.fileName.replace(/[^\w.\-]+/g, "_");
  await FileSystem.writeAsStringAsync(outUri, uint8ArrayToBase64(plaintext), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return { uri: outUri, mimeType: attachment.mimeType, fileName: attachment.fileName };
}

export type NewVaultRecord = {
  userId: string;
  categoryId: string;
  title: string;
  subtitle?: string;
  recordDate?: string;
  provider?: string;
  status?: VaultRecordStatus;
  tags?: string[];
  summary?: string;
  attachment?: VaultAttachment | null;
  fileNonce?: string | null;
  /** Caller-supplied DEK when the file was encrypted with the same key. */
  dek?: Uint8Array;
};

/** Create an E2EE vault record — metadata and files encrypted before upload. */
export async function createVaultRecord(input: NewVaultRecord): Promise<VaultRecord> {
  const pmk = await ensurePMK();
  const dek = input.dek ?? generateDEK();

  const meta: RecordMetadataPayload = {
    title: input.title,
    subtitle: input.subtitle ?? "",
    provider: input.provider ?? "",
    record_date: input.recordDate ?? null,
    tags: input.tags ?? [],
    summary: input.summary ?? "",
    file_name: input.attachment?.fileName,
    mime_type: input.attachment?.mimeType,
  };

  const { ciphertext: encMeta, nonce: metaNonce } = encryptMetadata(meta, dek);
  const { wrapped, nonce: dekWrapNonce } = wrapDekForPmk(dek, pmk);

  const { data, error } = await supabase
    .from("vault_records")
    .insert({
      user_id: input.userId,
      category_id: input.categoryId,
      title: PLACEHOLDER_TITLE,
      subtitle: "",
      record_date: input.recordDate ?? null,
      provider: "",
      status: input.status ?? "verified",
      encrypted: true,
      tags: [],
      summary: "",
      storage_path: input.attachment?.storagePath ?? null,
      file_name: input.attachment?.fileName ?? null,
      mime_type: input.attachment?.mimeType ?? null,
      file_size: input.attachment?.fileSize ?? null,
      wrapped_dek: toBase64(wrapped),
      dek_wrap_nonce: toBase64(dekWrapNonce),
      encrypted_metadata: toBase64(encMeta),
      metadata_nonce: toBase64(metaNonce),
      file_nonce: input.fileNonce ?? null,
      encryption_version: ENCRYPTION_VERSION,
    })
    .select("*")
    .single();

  if (error) throw error;
  return decryptRecordRow(data as RecordRow);
}

/** Fetch raw rows for records in scoped categories (used when issuing DEK grants). */
export async function fetchEncryptedRecordsForScopes(
  userId: string,
  categoryLabels: string[],
): Promise<RecordRow[]> {
  const { data: categories, error: catError } = await supabase
    .from("vault_categories")
    .select("id, label")
    .eq("user_id", userId);
  if (catError) throw catError;

  const categoryIds = (categories ?? [])
    .filter((c) => categoryLabels.includes(c.label))
    .map((c) => c.id);
  if (categoryIds.length === 0) return [];

  const { data, error } = await supabase
    .from("vault_records")
    .select("*")
    .eq("user_id", userId)
    .in("category_id", categoryIds)
    .gte("encryption_version", ENCRYPTION_VERSION);

  if (error) throw error;
  return (data ?? []) as RecordRow[];
}

export async function deleteVaultRecord(record: VaultRecord): Promise<void> {
  if (record.attachment?.storagePath) {
    const { error: storageError } = await supabase.storage
      .from(VAULT_BUCKET)
      .remove([record.attachment.storagePath]);
    if (storageError) throw storageError;
  }

  const { error } = await supabase
    .from("vault_records")
    .delete()
    .eq("id", record.id);
  if (error) throw error;
}
