-- ============================================================================
-- HealthNode — Sovereign Health Vault
-- Migration 0001: Core schema, RLS, adjacency-list graph, functions & triggers
-- ============================================================================
-- Design notes
--   * Every domain table is row-scoped to a single owner via `user_id` and
--     locked down with Row Level Security (RLS) so a user can only ever read or
--     write their own data.
--   * The "Health Brain" knowledge graph is modelled as a classic ADJACENCY
--     LIST: `graph_nodes.parent_id` is a self-referencing FK that encodes the
--     hierarchical (tree) edges. Non-tree "cross-silo" edges (the dotted links
--     in the UI) live in a separate `graph_edges` table so the tree stays clean.
--   * Recursive CTE helpers expose subtree traversal without N+1 round trips.
-- ============================================================================

create extension if not exists pgcrypto; -- gen_random_uuid()

-- ----------------------------------------------------------------------------
-- Enumerated types
-- ----------------------------------------------------------------------------
do $$ begin
  create type vault_record_status as enum ('verified', 'pending', 'expired');
exception when duplicate_object then null; end $$;

do $$ begin
  create type appointment_type as enum ('In-person', 'Video');
exception when duplicate_object then null; end $$;

do $$ begin
  create type appointment_status as enum ('upcoming', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type request_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type consent_status as enum ('active', 'revoked', 'expired');
exception when duplicate_object then null; end $$;

do $$ begin
  create type node_group as enum ('Root', 'Hub', 'SubHub', 'LeafData', 'Alert');
exception when duplicate_object then null; end $$;

do $$ begin
  create type activity_type as enum ('verification', 'scan', 'access', 'security');
exception when duplicate_object then null; end $$;

-- ----------------------------------------------------------------------------
-- profiles — 1:1 with auth.users
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  full_name      text not null default 'Vault Owner',
  health_handle  text unique,
  greeting       text not null default 'Welcome back',
  security_score int  not null default 98 check (security_score between 0 and 100),
  seeded         boolean not null default false,
  created_at     timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- vault_categories
-- ----------------------------------------------------------------------------
create table if not exists public.vault_categories (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  slug        text not null,
  label       text not null,
  icon        text not null,
  description text not null default '',
  sort_order  int  not null default 0,
  created_at  timestamptz not null default now(),
  unique (user_id, slug)
);
create index if not exists vault_categories_user_idx on public.vault_categories (user_id);

-- ----------------------------------------------------------------------------
-- vault_records
-- ----------------------------------------------------------------------------
create table if not exists public.vault_records (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  category_id   uuid not null references public.vault_categories (id) on delete cascade,
  title         text not null,
  subtitle      text not null default '',
  record_date   date,
  provider      text not null default '',
  status        vault_record_status not null default 'verified',
  encrypted     boolean not null default true,
  tags          text[] not null default '{}',
  summary       text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists vault_records_user_idx     on public.vault_records (user_id);
create index if not exists vault_records_category_idx on public.vault_records (category_id);

-- ----------------------------------------------------------------------------
-- doctors — each user keeps their own care-team directory
-- ----------------------------------------------------------------------------
create table if not exists public.doctors (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null,
  specialty  text not null default '',
  hospital   text not null default '',
  rating     numeric(2,1) not null default 5.0,
  available  text not null default '',
  phone      text not null default '',
  email      text not null default '',
  next_slot  text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists doctors_user_idx on public.doctors (user_id);

-- ----------------------------------------------------------------------------
-- appointments
-- ----------------------------------------------------------------------------
create table if not exists public.appointments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  doctor_id   uuid references public.doctors (id) on delete set null,
  doctor_name text not null,
  specialty   text not null default '',
  hospital    text not null default '',
  apt_date    text not null,
  apt_time    text not null,
  type        appointment_type   not null default 'In-person',
  status      appointment_status not null default 'upcoming',
  notes       text,
  created_at  timestamptz not null default now()
);
create index if not exists appointments_user_idx on public.appointments (user_id);

-- ----------------------------------------------------------------------------
-- access_requests
-- ----------------------------------------------------------------------------
create table if not exists public.access_requests (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  entity              text not null,
  doctor              text not null default '',
  department          text not null default '',
  purpose             text not null default '',
  requested_nodes     text[] not null default '{}',
  not_requested_nodes text[] not null default '{}',
  access_duration     text not null default '24 Hours',
  risk_score          text not null default 'Low',
  ai_summary          text not null default '',
  verified            boolean not null default false,
  status              request_status not null default 'pending',
  requested_at        timestamptz not null default now(),
  created_at          timestamptz not null default now()
);
create index if not exists access_requests_user_idx on public.access_requests (user_id);

-- ----------------------------------------------------------------------------
-- consent_tokens — active authorization keys (granted scopes)
-- ----------------------------------------------------------------------------
create table if not exists public.consent_tokens (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  request_id  uuid references public.access_requests (id) on delete set null,
  grantee     text not null,
  scope       text not null default '',
  status      consent_status not null default 'active',
  expires_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists consent_tokens_user_idx on public.consent_tokens (user_id);

-- ----------------------------------------------------------------------------
-- security_logs — AI fraud / guardrail auditor trail
-- ----------------------------------------------------------------------------
create table if not exists public.security_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  message    text not null,
  icon       text not null default 'shield-checkmark-outline',
  created_at timestamptz not null default now()
);
create index if not exists security_logs_user_idx on public.security_logs (user_id);

-- ----------------------------------------------------------------------------
-- activity_log — dashboard recent activity feed
-- ----------------------------------------------------------------------------
create table if not exists public.activity_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  title      text not null,
  subtitle   text not null default '',
  type       activity_type not null default 'access',
  created_at timestamptz not null default now()
);
create index if not exists activity_log_user_idx on public.activity_log (user_id);

-- ----------------------------------------------------------------------------
-- graph_nodes — ADJACENCY LIST (tree edges via parent_id)
-- ----------------------------------------------------------------------------
create table if not exists public.graph_nodes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  parent_id  uuid references public.graph_nodes (id) on delete cascade,
  label      text not null,
  node_group node_group not null default 'LeafData',
  level      int not null default 3 check (level between 0 and 6),
  is_alert   boolean not null default false,
  node_type  text,                       -- e.g. Medication / Provider / Diagnosis
  record_id  uuid references public.vault_records (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists graph_nodes_user_idx   on public.graph_nodes (user_id);
create index if not exists graph_nodes_parent_idx on public.graph_nodes (parent_id);

-- A user may only have one Root node (Tier 0)
create unique index if not exists graph_nodes_one_root_per_user
  on public.graph_nodes (user_id)
  where (parent_id is null);

-- ----------------------------------------------------------------------------
-- graph_edges — NON-TREE cross-silo links (the dotted UI links)
-- ----------------------------------------------------------------------------
create table if not exists public.graph_edges (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  source_id  uuid not null references public.graph_nodes (id) on delete cascade,
  target_id  uuid not null references public.graph_nodes (id) on delete cascade,
  is_cross_link boolean not null default true,
  created_at timestamptz not null default now(),
  check (source_id <> target_id)
);
create index if not exists graph_edges_user_idx on public.graph_edges (user_id);

-- ============================================================================
-- Recursive helpers (adjacency-list traversal)
-- ============================================================================

-- Return a node and all of its descendants (depth-first ordering), with the
-- computed depth relative to the requested root. Demonstrates the recursive
-- CTE pattern that makes adjacency lists cheap to traverse.
create or replace function public.graph_descendants(p_root uuid)
returns table (
  id uuid,
  parent_id uuid,
  label text,
  node_group node_group,
  level int,
  is_alert boolean,
  depth int,
  path uuid[]
)
language sql
stable
security invoker
as $$
  with recursive tree as (
    select n.id, n.parent_id, n.label, n.node_group, n.level, n.is_alert,
           0 as depth, array[n.id] as path
    from public.graph_nodes n
    where n.id = p_root
    union all
    select c.id, c.parent_id, c.label, c.node_group, c.level, c.is_alert,
           t.depth + 1, t.path || c.id
    from public.graph_nodes c
    join tree t on c.parent_id = t.id
    where not c.id = any(t.path)        -- cycle guard
  )
  select id, parent_id, label, node_group, level, is_alert, depth, path
  from tree
  order by path;
$$;

-- Convenience: full graph payload for the signed-in user (nodes + edges),
-- shaped for the force-graph frontend. Tree edges are derived from parent_id;
-- cross-links come from graph_edges.
create or replace function public.my_graph()
returns jsonb
language sql
stable
security invoker
as $$
  select jsonb_build_object(
    'nodes', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id,
        'label', n.label,
        'group', n.node_group,
        'level', n.level,
        'isAlert', n.is_alert,
        'parentId', n.parent_id,
        'nodeType', n.node_type
      ) order by n.level)
      from public.graph_nodes n
      where n.user_id = auth.uid()
    ), '[]'::jsonb),
    'links', (
      -- tree links (solid)
      select coalesce(jsonb_agg(link), '[]'::jsonb) from (
        select jsonb_build_object('source', n.parent_id, 'target', n.id, 'isCrossLink', false) as link
        from public.graph_nodes n
        where n.user_id = auth.uid() and n.parent_id is not null
        union all
        -- cross-silo links (dotted)
        select jsonb_build_object('source', e.source_id, 'target', e.target_id, 'isCrossLink', e.is_cross_link)
        from public.graph_edges e
        where e.user_id = auth.uid()
      ) links
    )
  );
$$;

-- ============================================================================
-- New-user bootstrap: create a profile row automatically
-- ============================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, health_handle, greeting)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', 'Vault Owner'),
    coalesce(new.raw_user_meta_data ->> 'health_handle', null),
    'Good morning'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================================
-- Row Level Security
-- ============================================================================
alter table public.profiles        enable row level security;
alter table public.vault_categories enable row level security;
alter table public.vault_records    enable row level security;
alter table public.doctors          enable row level security;
alter table public.appointments     enable row level security;
alter table public.access_requests  enable row level security;
alter table public.consent_tokens   enable row level security;
alter table public.security_logs    enable row level security;
alter table public.activity_log     enable row level security;
alter table public.graph_nodes      enable row level security;
alter table public.graph_edges      enable row level security;

-- profiles: a user manages only their own profile row (id == auth.uid())
drop policy if exists "profiles_self" on public.profiles;
create policy "profiles_self" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

-- Generic owner policy for every user_id-scoped table.
do $$
declare t text;
begin
  foreach t in array array[
    'vault_categories','vault_records','doctors','appointments',
    'access_requests','consent_tokens','security_logs','activity_log',
    'graph_nodes','graph_edges'
  ]
  loop
    execute format('drop policy if exists %I on public.%I;', t || '_owner', t);
    execute format(
      'create policy %I on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid());',
      t || '_owner', t
    );
  end loop;
end $$;

-- ============================================================================
-- Demo data seeder — populates the signed-in user's vault with the same
-- content the app shipped as mock data. Idempotent per user via profiles.seeded.
-- ============================================================================
create or replace function public.seed_demo_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c_rx uuid; c_lab uuid; c_alg uuid; c_img uuid; c_ins uuid; c_tl uuid;
  -- graph node handles
  n_root uuid; n_profile uuid; n_history uuid; n_security uuid;
  n_meds uuid; n_providers uuid;
  n_atorva uuid; n_city uuid; n_amit uuid; n_alert uuid;
begin
  if uid is null then
    raise exception 'seed_demo_data must be called by an authenticated user';
  end if;

  -- Run once per user.
  if exists (select 1 from public.profiles where id = uid and seeded) then
    return;
  end if;

  -- ---- Vault categories -----------------------------------------------------
  insert into public.vault_categories (user_id, slug, label, icon, description, sort_order) values
    (uid,'rx','Prescriptions','document-text-outline','Active and archived medication prescriptions',1) returning id into c_rx;
  insert into public.vault_categories (user_id, slug, label, icon, description, sort_order) values
    (uid,'lab','Lab Reports','flask-outline','Blood work, panels, and diagnostic results',2) returning id into c_lab;
  insert into public.vault_categories (user_id, slug, label, icon, description, sort_order) values
    (uid,'allergy','Allergies','warning-outline','Documented allergies and adverse reactions',3) returning id into c_alg;
  insert into public.vault_categories (user_id, slug, label, icon, description, sort_order) values
    (uid,'imaging','Imaging & Scans','scan-outline','Radiology, MRI, CT, and ultrasound reports',4) returning id into c_img;
  insert into public.vault_categories (user_id, slug, label, icon, description, sort_order) values
    (uid,'insurance','Insurance Documents','shield-outline','Policy cards, claims, and coverage letters',5) returning id into c_ins;
  insert into public.vault_categories (user_id, slug, label, icon, description, sort_order) values
    (uid,'timeline','Medical Timeline','time-outline','Chronological history of vault events',6) returning id into c_tl;

  -- ---- Vault records --------------------------------------------------------
  insert into public.vault_records (user_id,category_id,title,subtitle,record_date,provider,status,tags,summary) values
    (uid,c_rx,'Atorvastatin 20mg','1 tablet · nightly','2026-06-12','Dr. Amit Patel','verified','{Cardiology,Cholesterol}','Statin therapy for LDL management. Last refill verified by Apponimed Pharmacy.'),
    (uid,c_rx,'Metformin 500mg','1 tablet · twice daily','2026-05-28','Dr. Priya Sharma','verified','{Endocrine,Diabetes}','Type 2 diabetes maintenance dose. HbA1c stable at 6.4%.'),
    (uid,c_rx,'Amlodipine 5mg','1 tablet · morning','2026-05-15','Dr. Amit Patel','verified','{Cardiology,BP}','Hypertension control. BP avg 128/82 over last 30 days.'),
    (uid,c_rx,'Vitamin D3 60k IU','1 sachet · weekly','2026-04-02','Dr. Priya Sharma','verified','{Supplement}','Deficiency correction course — 8 weeks completed.'),
    (uid,c_rx,'Pantoprazole 40mg','1 tablet · before breakfast','2026-03-18','City General Hospital','expired','{GI}','GERD acute phase — course ended. No renewal requested.'),
    (uid,c_rx,'Azithromycin 500mg','3-day course','2026-02-10','Dr. Kavitha Menon','expired','{Antibiotic}','Upper respiratory infection. Course completed without adverse events.');

  insert into public.vault_records (user_id,category_id,title,subtitle,record_date,provider,status,tags,summary) values
    (uid,c_lab,'Lipid Profile','LDL 98 · HDL 52 · TG 140','2026-06-08','Apollo Diagnostics','verified','{Cardiology}','Within target range on current statin therapy.'),
    (uid,c_lab,'HbA1c','6.4%','2026-06-08','Apollo Diagnostics','verified','{Endocrine}','Improved from 6.9% six months ago.'),
    (uid,c_lab,'Complete Blood Count','All parameters normal','2026-05-20','City General Lab','verified','{Routine}','No anemia or leukocyte abnormalities detected.'),
    (uid,c_lab,'Liver Function Test','ALT 22 · AST 19','2026-05-20','City General Lab','verified','{Hepatic}','Normal hepatic panel — safe to continue statin.'),
    (uid,c_lab,'Renal Function Panel','Creatinine 0.9 mg/dL','2026-05-20','City General Lab','verified','{Renal}','eGFR > 90. No dose adjustment needed.'),
    (uid,c_lab,'Thyroid Panel (TSH)','TSH 2.1 mIU/L','2026-04-14','Apollo Diagnostics','verified','{Endocrine}','Euthyroid. Annual recheck recommended.');

  insert into public.vault_records (user_id,category_id,title,subtitle,record_date,provider,status,tags,summary) values
    (uid,c_alg,'Penicillin','Severe · Anaphylaxis risk','2020-01-05','City General Hospital','verified','{Drug,Critical}','Documented anaphylactic reaction in 2019. Absolute contraindication.'),
    (uid,c_alg,'Shellfish','Moderate · Urticaria','2018-03-12','Self-reported','verified','{Food}','Hives and facial swelling within 30 minutes of ingestion.'),
    (uid,c_alg,'Latex','Mild · Contact dermatitis','2021-08-22','Dr. Kavitha Menon','verified','{Environmental}','Localized rash from surgical gloves. Non-sterile alternatives used.'),
    (uid,c_alg,'Ibuprofen','Mild · GI upset','2023-11-03','Dr. Priya Sharma','pending','{Drug}','Nausea reported. Awaiting clinician confirmation for chart update.');

  insert into public.vault_records (user_id,category_id,title,subtitle,record_date,provider,status,tags,summary) values
    (uid,c_img,'Chest X-Ray','PA view · No acute findings','2026-06-01','City General Radiology','verified','{X-Ray}','Clear lung fields. No cardiomegaly.'),
    (uid,c_img,'ECG (12-lead)','Normal sinus rhythm','2026-06-01','City General Cardiology','verified','{Cardiac}','HR 72 bpm. No ST-T changes.'),
    (uid,c_img,'Abdominal Ultrasound','Liver & gallbladder normal','2026-03-22','Apollo Imaging','verified','{Ultrasound}','No cholelithiasis. Liver echotexture homogeneous.'),
    (uid,c_img,'MRI Lumbar Spine','Mild L4-L5 disc bulge','2026-01-15','Apollo Imaging','verified','{MRI}','No nerve root compression. Conservative management advised.');

  insert into public.vault_records (user_id,category_id,title,subtitle,record_date,provider,status,tags,summary) values
    (uid,c_ins,'Star Health Policy Card','Policy #SH-2024-88421','2026-04-01','Star Health Insurance','verified','{Active}','Family floater · 5L coverage · Valid until Mar 2027.'),
    (uid,c_ins,'Pre-Auth Approval — Cardiology','Auth #PA-99201','2026-05-30','Star Health Insurance','verified','{Pre-Auth}','Approved for City General consultation. Valid 30 days.'),
    (uid,c_ins,'Claim Settlement Letter','Claim #CL-44102 · 12,400','2026-02-18','Star Health Insurance','verified','{Claim}','Lab panel reimbursement settled to registered account.');

  insert into public.vault_records (user_id,category_id,title,subtitle,record_date,provider,status,tags,summary) values
    (uid,c_tl,'Cardiology Follow-up','BP review · Medication adjusted','2026-06-12','Dr. Amit Patel','verified','{Visit}','Amlodipine dose maintained. Next visit in 3 months.'),
    (uid,c_tl,'Pharmacy Verification','Atorvastatin node signed','2026-06-10','Apponimed Pharmacy','verified','{Verification}','Cryptographic signature applied to medication record.'),
    (uid,c_tl,'Lab Panel Drawn','Lipid + HbA1c + CBC','2026-06-08','Apollo Diagnostics','verified','{Lab}','Fasting sample collected at 7:30 AM.'),
    (uid,c_tl,'Access Granted','Apollo Hospital · 24h window','2026-06-05','Vault Access Control','expired','{Access}','Prescriptions + Allergies shared. Expired automatically.'),
    (uid,c_tl,'Vault Key Rotation','Asymmetric pair refreshed','2026-06-01','HealthNode Security','verified','{Security}','Scheduled rotation completed. Zero downtime.'),
    (uid,c_tl,'Endocrine Consultation','Diabetes management review','2026-05-28','Dr. Priya Sharma','verified','{Visit}','Metformin continued. Dietary counseling provided.');

  -- ---- Doctors --------------------------------------------------------------
  insert into public.doctors (user_id,name,specialty,hospital,rating,available,phone,email,next_slot) values
    (uid,'Dr. Amit Patel','Cardiology','City General Hospital',4.9,'Mon, Wed, Fri','+91 98765 43210','amit.patel@citygeneral.in','Jun 25 · 10:30 AM'),
    (uid,'Dr. Priya Sharma','Endocrinology','Apollo Health, Chennai',4.8,'Tue, Thu, Sat','+91 98765 43211','priya.sharma@apollo.in','Jun 26 · 2:00 PM'),
    (uid,'Dr. Abhishek Ranjan','Internal Medicine','Apollo Health, Chennai',4.7,'Mon–Fri','+91 98765 43212','abhishek.r@apollo.in','Jun 24 · 11:00 AM'),
    (uid,'Dr. Kavitha Menon','General Medicine','City General Hospital',4.6,'Mon, Tue, Thu','+91 98765 43213','kavitha.m@citygeneral.in','Jun 27 · 9:00 AM');

  -- ---- Appointments ---------------------------------------------------------
  insert into public.appointments (user_id,doctor_name,specialty,hospital,apt_date,apt_time,type,status,notes) values
    (uid,'Dr. Amit Patel','Cardiology','City General Hospital','Jun 25, 2026','10:30 AM','In-person','upcoming','BP review & medication follow-up'),
    (uid,'Dr. Priya Sharma','Endocrinology','Apollo Health, Chennai','Jun 08, 2026','3:00 PM','Video','completed','HbA1c discussion — Metformin continued'),
    (uid,'Dr. Kavitha Menon','General Medicine','City General Hospital','May 15, 2026','11:00 AM','In-person','completed','Annual wellness check');

  -- ---- Access requests ------------------------------------------------------
  insert into public.access_requests
    (user_id,entity,doctor,department,purpose,requested_nodes,not_requested_nodes,access_duration,risk_score,ai_summary,verified,status) values
    (uid,'Apollo Hospital','Dr. Abhishek Ranjan','Cardiology','Cardiology Consultation','{Prescriptions,Allergies}','{"Insurance History","Imaging & Scans"}','24 Hours','Low','Request aligns with consultation scope. No overreach detected — only prescriptions and allergies are requested.',true,'pending'),
    (uid,'Apponimed Pharmacy','Pharmacy Verification','Medication Safety','Prescription Verification','{Medications}','{"Lab Reports","Insurance Documents"}','1 Hour','Low','Single-node medication verification. Cryptographic signature required.',true,'pending');

  -- ---- Consent tokens (active key) -----------------------------------------
  insert into public.consent_tokens (user_id,grantee,scope,status,expires_at) values
    (uid,'Dr. Amit Patel (City General)','Medications List','active', now() + interval '42 minutes');

  -- ---- Security logs --------------------------------------------------------
  insert into public.security_logs (user_id,message,icon) values
    (uid,'Asymmetric public key successfully rotated on hardware storage.','key-outline'),
    (uid,'AI Pattern Daemon scanned cross-hospital access events. 0 Anomalies found.','scan-outline'),
    (uid,'Consent token issued to Dr. Amit Patel — 24h scope.','document-text-outline');

  -- ---- Activity feed --------------------------------------------------------
  insert into public.activity_log (user_id,title,subtitle,type) values
    (uid,'Pharmacy verified medication node','Apponimed Pharmacy · Cryptographic Signature','verification'),
    (uid,'AI Safety Agent scan completed','Prescription file · No conflicts found','scan'),
    (uid,'Access granted to Apollo Hospital','Prescriptions, Allergies · 24h window','access'),
    (uid,'Vault key rotation completed','Asymmetric pair refreshed','security');

  -- ---- Health Brain graph (adjacency list) ---------------------------------
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level) values (uid,null,'Riya','Root',0) returning id into n_root;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level) values (uid,n_root,'Medical profile','Hub',1) returning id into n_profile;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level) values (uid,n_root,'Medical history','Hub',1) returning id into n_history;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level) values (uid,n_root,'Security','Hub',1) returning id into n_security;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level) values (uid,n_profile,'Medications','SubHub',2) returning id into n_meds;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level) values (uid,n_history,'Providers','SubHub',2) returning id into n_providers;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level,node_type) values (uid,n_meds,'Atorvastatin 20mg','LeafData',3,'Medication') returning id into n_atorva;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level,node_type) values (uid,n_providers,'City General','LeafData',3,'Provider') returning id into n_city;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level,node_type) values (uid,n_providers,'Dr. Amit Patel','LeafData',3,'Provider') returning id into n_amit;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level,is_alert) values (uid,n_atorva,'Alert Flag #0241','Alert',3,true) returning id into n_alert;

  -- cross-silo (dotted) links
  insert into public.graph_edges (user_id,source_id,target_id) values
    (uid,n_atorva,n_amit),
    (uid,n_amit,n_city),
    (uid,n_atorva,n_alert);

  -- mark complete
  update public.profiles set seeded = true where id = uid;
end;
$$;

grant execute on function public.seed_demo_data() to authenticated;
grant execute on function public.my_graph() to authenticated;
grant execute on function public.graph_descendants(uuid) to authenticated;
