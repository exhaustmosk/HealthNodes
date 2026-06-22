-- ============================================================================
-- HealthNode — Migration 0004
-- Patient-Owned Digital Health Vault: original-document retention.
--
-- Until now `vault_records` stored only the *metadata* extracted from a
-- document (title, provider, tags, AI summary). The original PDF/photo was
-- analyzed and then discarded. This migration makes the vault a genuine secure
-- repository: the patient's original files are persisted in a PRIVATE Supabase
-- Storage bucket that only the owner can read/write, and each `vault_record`
-- gains a pointer to its stored object.
--
-- Ownership model (matches the rest of the schema):
--   * Files live at  <auth.uid()>/<object>  inside the `vault-documents` bucket.
--   * Storage RLS only ever lets a user touch objects whose FIRST path segment
--     equals their own auth.uid() — i.e. complete, exclusive ownership.
--   * The bucket is private; the app hands out short-lived SIGNED URLs on demand
--     so a document is never publicly reachable.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Attachment columns on vault_records
-- ----------------------------------------------------------------------------
alter table public.vault_records
  add column if not exists storage_path text,                 -- object key inside the bucket, e.g. "<uid>/169..-report.pdf"
  add column if not exists file_name    text,                 -- original filename for display/download
  add column if not exists mime_type    text,                 -- e.g. application/pdf, image/jpeg
  add column if not exists file_size    bigint;               -- bytes (nullable; absent for manual entries)

-- ----------------------------------------------------------------------------
-- 2. Private storage bucket for vault documents
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('vault-documents', 'vault-documents', false, 15728640)  -- 15 MB cap (mirrors backend MAX_UPLOAD_BYTES)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit;

-- ----------------------------------------------------------------------------
-- 3. Storage RLS — owner-only access, scoped by the first path segment
--    (storage.foldername(name))[1] is the "<uid>" folder a file is stored under.
-- ----------------------------------------------------------------------------
drop policy if exists "vault_docs_select" on storage.objects;
create policy "vault_docs_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'vault-documents'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists "vault_docs_insert" on storage.objects;
create policy "vault_docs_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'vault-documents'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists "vault_docs_update" on storage.objects;
create policy "vault_docs_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'vault-documents'
    and (storage.foldername(name))[1] = (auth.uid())::text
  )
  with check (
    bucket_id = 'vault-documents'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );

drop policy if exists "vault_docs_delete" on storage.objects;
create policy "vault_docs_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'vault-documents'
    and (storage.foldername(name))[1] = (auth.uid())::text
  );
