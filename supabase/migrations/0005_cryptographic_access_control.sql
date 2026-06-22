-- ============================================================================
-- HealthNode — Migration 0005
-- Cryptographic Signature-Based Access Control
--
-- Before any hospital, pharmacy, laboratory, or insurer can access a patient's
-- data, the patient must digitally sign an authorization payload with their
-- on-device Ed25519 key. Inbound requests from registered entities carry a
-- requester signature that the app verifies before the patient approves.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Patient signing keys on profiles
-- ----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists public_key       text,          -- base64 Ed25519 public key (32 bytes)
  add column if not exists key_fingerprint  text,          -- sha256 hex prefix for display
  add column if not exists key_algorithm    text not null default 'Ed25519',
  add column if not exists key_created_at   timestamptz;

-- ----------------------------------------------------------------------------
-- 2. Registered healthcare entities (hospitals, pharmacies, labs, insurers)
--    Public keys only — private keys live with the entity (demo simulator derives
--    deterministic demo keys from slug on-device).
-- ----------------------------------------------------------------------------
create table if not exists public.registered_entities (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  name          text not null,
  entity_type   text not null check (entity_type in ('hospital', 'pharmacy', 'laboratory', 'insurer')),
  public_key    text not null,
  key_fingerprint text not null,
  key_algorithm text not null default 'Ed25519',
  verified      boolean not null default true,
  created_at    timestamptz not null default now()
);

alter table public.registered_entities enable row level security;

drop policy if exists "registered_entities_read" on public.registered_entities;
create policy "registered_entities_read" on public.registered_entities
  for select to authenticated
  using (true);

drop policy if exists "registered_entities_upsert" on public.registered_entities;
create policy "registered_entities_upsert" on public.registered_entities
  for insert to authenticated
  with check (true);

drop policy if exists "registered_entities_update" on public.registered_entities;
create policy "registered_entities_update" on public.registered_entities
  for update to authenticated
  using (true)
  with check (true);

-- ----------------------------------------------------------------------------
-- 3. Signed request + authorization columns
-- ----------------------------------------------------------------------------
alter table public.access_requests
  add column if not exists entity_id            uuid references public.registered_entities (id) on delete set null,
  add column if not exists request_payload      jsonb,
  add column if not exists payload_hash         text,
  add column if not exists requester_signature  text,
  add column if not exists patient_signature    text,
  add column if not exists signed_at            timestamptz,
  add column if not exists signature_algorithm  text not null default 'Ed25519';

alter table public.consent_tokens
  add column if not exists authorization_payload jsonb,
  add column if not exists payload_hash          text,
  add column if not exists patient_signature     text,
  add column if not exists signature_algorithm   text not null default 'Ed25519',
  add column if not exists grantee_fingerprint   text;

-- Immutable audit of signature verification events
create table if not exists public.authorization_proofs (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  consent_id      uuid references public.consent_tokens (id) on delete set null,
  request_id      uuid references public.access_requests (id) on delete set null,
  event_type      text not null,   -- signed_approve, signed_reject, verified, revoked
  payload_hash    text,
  signature_valid boolean,
  message         text not null default '',
  created_at      timestamptz not null default now()
);
create index if not exists authorization_proofs_user_idx on public.authorization_proofs (user_id);

alter table public.authorization_proofs enable row level security;
drop policy if exists "authorization_proofs_owner" on public.authorization_proofs;
create policy "authorization_proofs_owner" on public.authorization_proofs
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. Expire stale consent tokens automatically on read
-- ----------------------------------------------------------------------------
create or replace function public.expire_stale_consents()
returns void
language sql
security definer
set search_path = public
as $$
  update public.consent_tokens
  set status = 'expired'
  where status = 'active'
    and expires_at is not null
    and expires_at < now();
$$;

grant execute on function public.expire_stale_consents() to authenticated;
