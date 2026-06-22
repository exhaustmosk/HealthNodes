import type { Database } from "@/lib/database.types";
import { DEFAULT_PREFERENCES, type Preferences, type Profile } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

function mapPreferences(raw: Record<string, unknown> | null | undefined): Preferences {
  const p = (raw ?? {}) as Partial<Record<keyof Preferences, unknown>>;
  const pick = (key: keyof Preferences) =>
    typeof p[key] === "boolean" ? (p[key] as boolean) : DEFAULT_PREFERENCES[key];
  return {
    aiAnomalyMonitoring: pick("aiAnomalyMonitoring"),
    requireApproval: pick("requireApproval"),
    shareCrossLinks: pick("shareCrossLinks"),
    notifyAccessRequests: pick("notifyAccessRequests"),
    notifyAppointments: pick("notifyAppointments"),
    notifySecurityAlerts: pick("notifySecurityAlerts"),
  };
}

function mapProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    fullName: row.full_name,
    healthHandle: row.health_handle,
    greeting: row.greeting,
    securityScore: row.security_score,
    preferences: mapPreferences(row.preferences),
    publicKey: row.public_key ?? null,
    keyFingerprint: row.key_fingerprint ?? null,
    keyAlgorithm: row.key_algorithm ?? null,
    keyCreatedAt: row.key_created_at ?? null,
  };
}

export async function fetchProfile(): Promise<Profile> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("Not signed in.");

  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (error) throw error;

  if (data) return mapProfile(data as ProfileRow);

  const meta = user.user_metadata ?? {};
  const { data: created, error: insertError } = await supabase
    .from("profiles")
    .upsert({
      id: user.id,
      full_name: (meta.full_name as string | undefined) ?? "Vault Owner",
      health_handle: (meta.health_handle as string | undefined) ?? null,
      greeting: "Good morning",
    })
    .select("*")
    .single();

  if (insertError) throw insertError;
  return mapProfile(created as ProfileRow);
}

export type ProfileUpdate = {
  fullName?: string;
  healthHandle?: string | null;
};

/** Persist editable profile fields for the signed-in user. */
export async function updateProfile(update: ProfileUpdate): Promise<Profile> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("Not signed in.");

  const patch: Database["public"]["Tables"]["profiles"]["Update"] = {};
  if (update.fullName !== undefined) patch.full_name = update.fullName.trim();
  if (update.healthHandle !== undefined) {
    const handle = (update.healthHandle ?? "").trim().replace(/^@/, "");
    patch.health_handle = handle.length ? handle : null;
  }

  const { data, error } = await supabase
    .from("profiles")
    .update(patch)
    .eq("id", user.id)
    .select("*")
    .single();

  if (error) throw error;
  return mapProfile(data as ProfileRow);
}

/** Persist the full preferences bag for the signed-in user. */
export async function updatePreferences(prefs: Preferences): Promise<Profile> {
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError) throw userError;
  if (!user) throw new Error("Not signed in.");

  const { data, error } = await supabase
    .from("profiles")
    .update({ preferences: prefs })
    .eq("id", user.id)
    .select("*")
    .single();

  if (error) throw error;
  return mapProfile(data as ProfileRow);
}

/**
 * Ensure the signed-in user's vault has demo content. Safe to call on every
 * authenticated launch — the SQL function is a no-op once `seeded` is true.
 */
export async function ensureSeeded(): Promise<void> {
  const { error } = await supabase.rpc("seed_demo_data");
  if (error) {
    if (
      error.code === "42883" ||
      error.code === "PGRST202" ||
      /seed_demo_data/i.test(error.message ?? "")
    ) {
      throw new Error(
        "Database setup incomplete. Run supabase/migrations/0001_init.sql and " +
          "0002_structure_only_seed.sql in the Supabase SQL Editor.",
      );
    }
    throw error;
  }
}
