-- ============================================================================
-- HealthNode — Migration 0008
-- AI-Based Fraud & Prescription Pattern Detection — scan audit trail
-- ============================================================================

create table if not exists public.fraud_detection_scans (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references auth.users (id) on delete cascade,
  consent_id            uuid references public.consent_tokens (id) on delete set null,
  authorization_label   text not null default 'patient_self',
  risk_level            text not null default 'none',
  prescription_count    int not null default 0,
  insurance_count       int not null default 0,
  finding_count         int not null default 0,
  findings              jsonb not null default '[]'::jsonb,
  summary               text not null default '',
  used_ai               boolean not null default false,
  created_at            timestamptz not null default now()
);

create index if not exists fraud_detection_scans_user_idx
  on public.fraud_detection_scans (user_id, created_at desc);

alter table public.fraud_detection_scans enable row level security;

drop policy if exists "fraud_detection_scans_owner" on public.fraud_detection_scans;
create policy "fraud_detection_scans_owner" on public.fraud_detection_scans
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
