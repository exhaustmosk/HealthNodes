import type { PostgrestError } from "@supabase/supabase-js";

const INVALID_KEY_HINT =
  "Invalid Supabase anon key. Open Supabase Dashboard → Project Settings → API, " +
  "copy the anon public key into .env as EXPO_PUBLIC_SUPABASE_ANON_KEY, then restart with: npx expo start -c";

/** Turn Supabase / network failures into actionable copy for the UI. */
export function formatSupabaseError(error: unknown): string {
  if (!error) return "Unknown error.";

  if (error instanceof Error) {
    const msg = error.message;
    if (/invalid api key/i.test(msg) || /jwt/i.test(msg)) return INVALID_KEY_HINT;
    if (/seed_demo_data/i.test(msg) || /42883/.test(msg)) {
      return (
        "Database setup incomplete. In the Supabase SQL Editor, run " +
        "supabase/migrations/0001_init.sql then 0002_structure_only_seed.sql."
      );
    }
    if (/preferences/i.test(msg) || /column .* does not exist/i.test(msg) || /PGRST204/.test(msg)) {
      return "Settings storage missing. Run supabase/migrations/0003_profile_preferences.sql in the Supabase SQL Editor.";
    }
    if (/network request failed/i.test(msg)) {
      return "Cannot reach Supabase. Check EXPO_PUBLIC_SUPABASE_URL and your network connection.";
    }
    return msg;
  }

  const pg = error as PostgrestError;
  if (pg?.message) {
    if (/invalid api key/i.test(pg.message)) return INVALID_KEY_HINT;
    return pg.message;
  }

  return String(error);
}

export function getQueryErrorMessage(error: unknown): string {
  return formatSupabaseError(error);
}
