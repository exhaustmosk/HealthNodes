import type { Database } from "@/lib/database.types";
import type { Profile } from "@/lib/models";
import { supabase } from "@/lib/supabase";

type ProfileRow = Database["public"]["Tables"]["profiles"]["Row"];

export async function fetchProfile(): Promise<Profile> {
  const { data, error } = await supabase.from("profiles").select("*").single();
  if (error) throw error;
  const row = data as ProfileRow;
  return {
    id: row.id,
    fullName: row.full_name,
    healthHandle: row.health_handle,
    greeting: row.greeting,
    securityScore: row.security_score,
  };
}

/**
 * Ensure the signed-in user's vault has demo content. Safe to call on every
 * authenticated launch — the SQL function is a no-op once `seeded` is true.
 */
export async function ensureSeeded(): Promise<void> {
  const { error } = await supabase.rpc("seed_demo_data");
  if (error) throw error;
}
