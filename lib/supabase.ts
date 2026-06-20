import "react-native-url-polyfill/auto";

import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "./database.types";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();

const PLACEHOLDER_KEY =
  /PASTE_|your-anon|placeholder|public-anon-key/i;

/** Returns a human-readable setup error, or null when env looks valid. */
export function getSupabaseConfigError(): string | null {
  if (!supabaseUrl) {
    return "Missing EXPO_PUBLIC_SUPABASE_URL in .env (copy from Supabase Dashboard → API).";
  }
  if (!supabaseAnonKey) {
    return "Missing EXPO_PUBLIC_SUPABASE_ANON_KEY in .env (copy the anon public key from Supabase Dashboard → API).";
  }
  if (!supabaseUrl.includes(".supabase.co")) {
    return "EXPO_PUBLIC_SUPABASE_URL does not look like a Supabase project URL.";
  }
  if (!supabaseAnonKey.startsWith("eyJ")) {
    return (
      "EXPO_PUBLIC_SUPABASE_ANON_KEY must be a JWT starting with eyJ. " +
      "Paste the anon public key from Supabase Dashboard → API — not the service_role key."
    );
  }
  if (PLACEHOLDER_KEY.test(supabaseAnonKey)) {
    return (
      "EXPO_PUBLIC_SUPABASE_ANON_KEY is still a placeholder. " +
      "Paste your real anon public key from Supabase Dashboard → API, then run: npx expo start -c"
    );
  }
  return null;
}

/** True only when env vars look like a real Supabase project (not placeholders). */
export const isSupabaseConfigured = getSupabaseConfigError() === null;

if (!isSupabaseConfigured) {
  console.warn("[HealthNode] Supabase misconfigured:", getSupabaseConfigError());
}

export const supabase = createClient<Database>(
  supabaseUrl ?? "https://placeholder.supabase.co",
  supabaseAnonKey ?? "public-anon-key-placeholder",
  {
    auth: {
      storage: AsyncStorage,
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
    },
  },
);
