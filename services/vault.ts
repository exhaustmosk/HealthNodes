import type { Ionicons } from "@expo/vector-icons";

import { formatRecordDate } from "@/lib/format";
import type { Database, VaultRecordStatus } from "@/lib/database.types";
import type { VaultCategory, VaultRecord } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type CategoryRow = Database["public"]["Tables"]["vault_categories"]["Row"];
type RecordRow = Database["public"]["Tables"]["vault_records"]["Row"];
type IoniconName = keyof typeof Ionicons.glyphMap;

function mapRecord(row: RecordRow): VaultRecord {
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
  };
}

/** Fetch categories and records in two queries (avoids PostgREST embed issues). */
export async function fetchVaultCategories(): Promise<VaultCategory[]> {
  const { data: categories, error: catError } = await supabase
    .from("vault_categories")
    .select("*")
    .order("sort_order", { ascending: true });

  if (catError) throw catError;

  const { data: records, error: recError } = await supabase
    .from("vault_records")
    .select("*");

  if (recError) throw recError;

  const byCategory = new Map<string, RecordRow[]>();
  for (const row of records ?? []) {
    const list = byCategory.get(row.category_id) ?? [];
    list.push(row);
    byCategory.set(row.category_id, list);
  }

  return (categories ?? []).map((cat) => {
    const catRecords = [...(byCategory.get(cat.id) ?? [])].sort((a, b) =>
      (b.record_date ?? "").localeCompare(a.record_date ?? ""),
    );
    return {
      id: cat.id,
      slug: cat.slug,
      label: cat.label,
      icon: cat.icon as IoniconName,
      description: cat.description,
      records: catRecords.map(mapRecord),
    };
  });
}

export type NewVaultRecord = {
  userId: string;
  categoryId: string;
  title: string;
  subtitle?: string;
  recordDate?: string; // YYYY-MM-DD
  provider?: string;
  status?: VaultRecordStatus;
  tags?: string[];
  summary?: string;
};

export async function createVaultRecord(input: NewVaultRecord): Promise<VaultRecord> {
  const { data, error } = await supabase
    .from("vault_records")
    .insert({
      user_id: input.userId,
      category_id: input.categoryId,
      title: input.title,
      subtitle: input.subtitle ?? "",
      record_date: input.recordDate ?? null,
      provider: input.provider ?? "",
      status: input.status ?? "verified",
      tags: input.tags ?? [],
      summary: input.summary ?? "",
    })
    .select("*")
    .single();

  if (error) throw error;
  return mapRecord(data as RecordRow);
}
