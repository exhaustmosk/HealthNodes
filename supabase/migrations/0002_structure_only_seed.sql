-- ============================================================================
-- HealthNode — Migration 0002
-- Replace the demo-content seeder with a STRUCTURE-ONLY seeder.
--
-- A new vault should start EMPTY of medical content. The user fills it via the
-- Upload flow (vault records) and the Requests generator (access requests).
-- We still seed the empty scaffolding so the app has somewhere to put things:
--   * 6 empty vault categories
--   * the care-team doctor directory (needed to book appointments)
--   * the Health Brain graph skeleton (Root → Hubs → Sub-Hubs, no leaves)
--   * a couple of system security-audit entries
-- No vault_records, access_requests, consent_tokens, appointments or activity.
-- ============================================================================

create or replace function public.seed_demo_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  uname text;
  c_rx uuid; c_lab uuid; c_alg uuid; c_img uuid; c_ins uuid; c_tl uuid;
  n_root uuid; n_profile uuid; n_history uuid; n_security uuid;
  n_meds uuid; n_providers uuid;
begin
  if uid is null then
    raise exception 'seed_demo_data must be called by an authenticated user';
  end if;

  -- Run once per user.
  if exists (select 1 from public.profiles where id = uid and seeded) then
    return;
  end if;

  select split_part(coalesce(full_name, 'My Vault'), ' ', 1)
    into uname
    from public.profiles where id = uid;

  -- ---- Empty vault categories (structure only) -----------------------------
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

  -- ---- Care-team directory (needed to book appointments) -------------------
  insert into public.doctors (user_id,name,specialty,hospital,rating,available,phone,email,next_slot) values
    (uid,'Dr. Amit Patel','Cardiology','City General Hospital',4.9,'Mon, Wed, Fri','+91 98765 43210','amit.patel@citygeneral.in','Jun 25 · 10:30 AM'),
    (uid,'Dr. Priya Sharma','Endocrinology','Apollo Health, Chennai',4.8,'Tue, Thu, Sat','+91 98765 43211','priya.sharma@apollo.in','Jun 26 · 2:00 PM'),
    (uid,'Dr. Abhishek Ranjan','Internal Medicine','Apollo Health, Chennai',4.7,'Mon–Fri','+91 98765 43212','abhishek.r@apollo.in','Jun 24 · 11:00 AM'),
    (uid,'Dr. Kavitha Menon','General Medicine','City General Hospital',4.6,'Mon, Tue, Thu','+91 98765 43213','kavitha.m@citygeneral.in','Jun 27 · 9:00 AM');

  -- ---- Health Brain graph skeleton (no leaf data) --------------------------
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level)
    values (uid,null,uname,'Root',0) returning id into n_root;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level)
    values (uid,n_root,'Medical profile','Hub',1) returning id into n_profile;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level)
    values (uid,n_root,'Medical history','Hub',1) returning id into n_history;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level)
    values (uid,n_root,'Security','Hub',1) returning id into n_security;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level)
    values (uid,n_profile,'Medications','SubHub',2) returning id into n_meds;
  insert into public.graph_nodes (user_id,parent_id,label,node_group,level)
    values (uid,n_history,'Providers','SubHub',2) returning id into n_providers;

  -- ---- System security-audit entries ---------------------------------------
  insert into public.security_logs (user_id,message,icon) values
    (uid,'Asymmetric key pair generated on-device. Vault initialized.','key-outline'),
    (uid,'AI Pattern Daemon armed. Monitoring for anomalous access.','scan-outline');

  update public.profiles set seeded = true where id = uid;
end;
$$;

grant execute on function public.seed_demo_data() to authenticated;

-- ----------------------------------------------------------------------------
-- One-time cleanup for accounts that were already seeded with demo content.
-- Wipes per-user content and re-arms the seeder so the structure-only version
-- runs again on the next authenticated app launch.
-- (Safe for a dev project — there is no real user data yet.)
-- ----------------------------------------------------------------------------
truncate table
  public.graph_edges,
  public.graph_nodes,
  public.vault_records,
  public.vault_categories,
  public.access_requests,
  public.consent_tokens,
  public.appointments,
  public.activity_log,
  public.security_logs,
  public.doctors
  cascade;

update public.profiles set seeded = false;
