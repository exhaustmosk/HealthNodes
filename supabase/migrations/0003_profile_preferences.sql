-- ============================================================================
-- HealthNode — Migration 0003
-- Add a per-user `preferences` JSONB bag on profiles to back the Settings tab
-- (privacy controls + notification toggles). Defaults to an empty object; the
-- app merges in its own defaults for any missing keys.
--
-- profiles already has RLS ("profiles_self"), so a user can only read/write
-- their own preferences — no extra policies needed.
-- ============================================================================

alter table public.profiles
  add column if not exists preferences jsonb not null default '{}'::jsonb;
