# HealthNode — Supabase Setup Guide

This guide takes you from an empty Supabase project to a fully working backend for
the HealthNode app. The React Native frontend is already wired up — once you
complete the steps below, every screen reads and writes live data.

---

## 0. Architecture at a glance

```
Expo / React Native app
   │
   ├─ context/AuthContext.tsx      → Supabase Auth (email + password)
   ├─ lib/supabase.ts              → typed supabase-js client (AsyncStorage session)
   ├─ services/*.ts                → one module per domain (vault, doctors, …)
   ├─ hooks/useHealthData.ts       → React Query hooks (cache + loading/error)
   └─ screens                      → consume hooks, render live data
   │
   ▼
Supabase Postgres
   ├─ profiles, vault_*, doctors, appointments, access_requests,
   │  consent_tokens, security_logs, activity_log
   ├─ graph_nodes  ← ADJACENCY LIST (parent_id self-FK = tree edges)
   ├─ graph_edges  ← non-tree cross-silo links (the dotted UI links)
   ├─ RLS on every table (auth.uid() = user_id)
   └─ functions: handle_new_user(), seed_demo_data(), my_graph(), graph_descendants()
```

The "Health Brain" graph is the centrepiece. It uses the **adjacency list model**:
each node stores a `parent_id` pointing at its parent, so the hierarchy is encoded
with a single self-referencing foreign key. Non-hierarchical "cross-silo" links
(e.g. _Atorvastatin → Dr. Amit Patel_) live in a separate `graph_edges` table so the
tree stays clean and recursive traversal stays cheap.

---

## 1. Create a Supabase project

1. Go to <https://supabase.com/dashboard> and create a new project.
2. Pick a strong database password and a region close to your users.
3. Wait for provisioning to finish (~2 minutes).

---

## 2. Configure the app environment

1. In the dashboard: **Project Settings → API**.
2. Copy the **Project URL** and the **anon / public** key.
3. In the repo root, copy the example env file and fill it in:

```bash
cp .env.example .env
```

```dotenv
EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT-ref.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
```

> The anon key is safe to ship in the client — Row Level Security is what protects
> the data. Never put the **service_role** key in the app.

4. Restart Expo so the new env vars are inlined:

```bash
npx expo start -c
```

---

## 3. Run the database migration

This creates every table, enum, index, RLS policy, function, and trigger.

### Option A — Dashboard (quickest)

1. Open **SQL Editor → New query**.
2. Paste the entire contents of [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql) and **Run**.
3. New query again, paste [`supabase/migrations/0002_structure_only_seed.sql`](supabase/migrations/0002_structure_only_seed.sql) and **Run**.
   - `0001` creates the schema. `0002` switches the seeder to **structure-only**
     (empty vault, no demo records or access requests) and clears any demo data
     left over from earlier testing.
4. New query again, paste [`supabase/migrations/0003_profile_preferences.sql`](supabase/migrations/0003_profile_preferences.sql) and **Run** (adds the Settings `preferences` bag).
5. New query again, paste [`supabase/migrations/0004_vault_documents_storage.sql`](supabase/migrations/0004_vault_documents_storage.sql) and **Run**.
   - `0004` enables **original-document retention**: it adds file columns to
     `vault_records`, creates the **private `vault-documents` Storage bucket**, and
     installs owner-only Storage RLS so each patient can read/write only files under
     their own `<auth.uid()>/…` folder.
6. New query again, paste [`supabase/migrations/0005_cryptographic_access_control.sql`](supabase/migrations/0005_cryptographic_access_control.sql) and **Run**.
   - `0005` adds **Ed25519 signature-based access control**: patient signing keys on
     `profiles`, `registered_entities` (hospitals/pharmacies/labs/insurers), signed
     request/authorization columns, and an `authorization_proofs` audit trail.
7. New query again, paste [`supabase/migrations/0006_e2ee.sql`](supabase/migrations/0006_e2ee.sql) and **Run**.
   - `0006` adds **end-to-end encryption at rest**: DEK envelope columns on
     `vault_records`, X25519 encryption keys on `registered_entities`, and
     `record_key_grants` on `consent_tokens`.
8. New query again, paste [`supabase/migrations/0007_clinical_safety.sql`](supabase/migrations/0007_clinical_safety.sql) and **Run**.
   - `0007` adds **`clinical_safety_scans`** — audit trail for the Clinical Safety Agent.

### Option B — Supabase CLI

```bash
npm i -g supabase
supabase link --project-ref YOUR-PROJECT-ref
supabase db push          # applies everything in supabase/migrations/
```

---

## 4. Configure Auth

The app uses **email + password** auth.

1. Go to **Authentication → Providers → Email** and make sure it is enabled.
2. **For development**, turn **OFF** "Confirm email"
   (**Authentication → Sign In / Providers → Email → Confirm email**). This lets a
   new sign-up log in immediately so demo data seeds right away.
3. For production, leave confirmation on; the sign-up screen shows a "confirm your
   email" notice and seeding happens automatically on the first authenticated load.

---

## 5. Create your first account

1. Launch the app and tap **Create account**.
2. Fill in name, health handle, **email**, and a **password** (≥ 6 chars).
3. Finish the flow. On success the app:
   - inserts a `profiles` row (via the `on_auth_user_created` trigger), and
   - calls the `seed_demo_data()` RPC, which sets up the **empty scaffolding**:
     6 empty vault categories, your care-team doctor directory, and the Health
     Brain graph skeleton (Root → Hubs → Sub-Hubs). **No medical records or
     access requests are pre-filled.**

You'll land on an empty dashboard. Fill it in by:
- **Vault** → tap **Upload** to scan a document, review the extracted record, and
  save it. Medication entries also grow the Health Brain graph.
- **Requests** → tap **Simulate incoming request** to generate a realistic
  inbound access request (scoped to your actual vault categories).
- **Connect** → book appointments against the seeded doctor directory.

> Seeding is **idempotent** — it runs once per user (guarded by `profiles.seeded`)
> and only ever creates empty structure, never content.

---

## 6. How the pieces map to the UI

| Screen | Tables / RPC | Hook |
| --- | --- | --- |
| Dashboard | `profiles`, `vault_records` (count), `consent_tokens` (count), `access_requests` | `useProfile`, `useSnapshotStats`, `usePendingRequests` |
| Vault | `vault_categories` + `vault_records` + `vault-documents` Storage bucket | `useVaultCategories`, `useCreateRecord`, `useDeleteRecord` |
| Requests | `access_requests` → signed `consent_tokens` + `authorization_proofs` | `usePendingRequests`, `useDecideRequest`, `useVerifyConsent` |
| Mind Map | `my_graph()` RPC over `graph_nodes` + `graph_edges` | `useGraph` |
| Connect | `doctors`, `appointments` | `useDoctors`, `useAppointments`, `useBookAppointment` |
| Consent | `consent_tokens`, `security_logs` | `useActiveConsents`, `useRevokeConsent`, `useSecurityLogs` |
| Profile | `profiles` | `useProfile` |
| Upload | inserts into `graph_nodes` (adjacency list) | `useAddGraphLeaf` |

---

## 7. Working with the graph (adjacency list)

Fetch the whole graph for the signed-in user, already shaped for the force-graph
WebView (tree links derived from `parent_id`, cross links from `graph_edges`):

```sql
select public.my_graph();
```

Traverse a subtree with a recursive CTE (depth + path included):

```sql
select * from public.graph_descendants('<node-uuid>');
```

Add a node under a parent (this is exactly what the Upload screen does):

```sql
insert into public.graph_nodes (user_id, parent_id, label, node_group, level, node_type)
values (auth.uid(), '<parent-uuid>', 'Lisinopril 10mg', 'LeafData', 3, 'Medication');
```

Add a cross-silo (dotted) link:

```sql
insert into public.graph_edges (user_id, source_id, target_id)
values (auth.uid(), '<source-uuid>', '<target-uuid>');
```

---

## 8. Security model (RLS)

Every table has Row Level Security enabled with a single owner policy:

```sql
using (user_id = auth.uid()) with check (user_id = auth.uid())
```

`profiles` uses `id = auth.uid()`. This means a logged-in user can only ever see and
mutate their own rows — even though the app ships the anon key publicly. The
`seed_demo_data()` and `handle_new_user()` functions are `SECURITY DEFINER` so they
can bootstrap rows for the current user safely.

### Patient-owned document vault (Storage)

Original documents (PDFs/photos) are kept in the **private** `vault-documents`
bucket, never publicly reachable. Every object is stored under the owner's UUID
folder and Storage RLS enforces exclusive ownership:

```sql
bucket_id = 'vault-documents'
and (storage.foldername(name))[1] = (auth.uid())::text
```

- **Upload** — the app reads the picked file, encrypts it with a per-record DEK
  (XChaCha20-Poly1305), wraps the DEK with the patient's PMK (SecureStore), and
  uploads **ciphertext** to `<auth.uid()>/<timestamp>-<name>.enc`. Metadata
  (title, provider, tags, summary) is also encrypted client-side before the row
  is inserted.
- **View / Download / Share** — the app downloads ciphertext via a signed URL,
  unwraps the DEK with the PMK, and decrypts locally. Plaintext never sits in
  Postgres or Storage.
- **Delete (complete control)** — `useDeleteRecord` removes the Storage object
  first, then the row, so a patient can permanently erase any record and its file.

### Cryptographic signature-based access control

Before any hospital, pharmacy, laboratory, or insurer can access data:

1. **Entity signs the request** — inbound requests include an Ed25519 requester
   signature verified against the entity's registered public key in
   `registered_entities`.
2. **Patient signs the approval** — approving an request builds a canonical
   `authorization_payload` and signs it with the patient's on-device private key
   (stored in SecureStore). The signature is stored on `consent_tokens`.
3. **Verification** — the Consent Registry can re-verify signatures locally; third
   parties can call `POST /verify-authorization` on the Python backend to validate
   a consent before releasing scoped data.

Patient signing keys live in `profiles.public_key` (public) and SecureStore (private).
No access is granted without a valid patient signature on approve.

### End-to-end encrypted medical data storage

All **new** vault records use client-side envelope encryption (migration `0006`):

| Layer | Location | Algorithm |
| --- | --- | --- |
| Patient Master Key (PMK) | SecureStore `healthnode_pmk` | 32 random bytes |
| Data Encryption Key (DEK) | Per record, wrapped on `vault_records.wrapped_dek` | XChaCha20-Poly1305 |
| File + metadata | Storage bucket + `encrypted_metadata` column | XChaCha20-Poly1305 |

On **approve**, scoped record DEKs are re-wrapped for the grantee's X25519 public key
(`registered_entities.encryption_public_key`) and stored in
`consent_tokens.record_key_grants`. The Consent Registry **Open Access Session**
button simulates grantee-side decrypt using demo entity keys.

Legacy rows (`encryption_version = 0`, e.g. demo seed data) remain plaintext until
re-uploaded.

### AI-Based Clinical Safety Agent

The **Clinical Safety Agent** (Home → Clinical Safety Agent, or `/safety`) analyzes
authorized prescription and allergy histories for:

- Drug–drug interactions (rule catalog + optional local LLM overlay)
- Duplicate medications
- Allergy conflicts (e.g. penicillin allergy vs beta-lactam Rx)
- Polypharmacy and other safety risks

Scans persist to `clinical_safety_scans`. High-severity findings also create **Alert**
nodes on the Health Brain graph. The Python backend exposes
`POST /clinical-safety/analyze` on the same host as document ingestion
(`EXPO_PUBLIC_INGEST_API_URL`). Offline rule-based analysis runs automatically when the
backend is unreachable.

---

## 9. Regenerating TypeScript types (optional)

`lib/database.types.ts` is hand-authored to match the migration. To regenerate it
from your live schema instead:

```bash
npx supabase gen types typescript --project-id YOUR-PROJECT-ref > lib/database.types.ts
```

(You'll want to re-add the `GraphPayload` export at the bottom, which describes the
`my_graph()` JSON shape.)

---

## 10. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login screen shows a yellow "Supabase isn't configured" banner | `.env` is missing/empty — fill it and restart with `expo start -c`. |
| Sign-up succeeds but no data appears | Email confirmation is on and there's no session yet. Confirm the email, then sign in — seeding runs on first authenticated load. |
| `permission denied for table …` | RLS is on but you're not authenticated, or the migration's policies didn't run. Re-run `0001_init.sql`. |
| Graph is empty | `seed_demo_data()` hasn't run. Sign out/in, or run `select public.seed_demo_data();` in the SQL editor while authenticated. |
| Upload says "Bucket not found" or document won't open | `0004_vault_documents_storage.sql` hasn't run. Re-run it so the private `vault-documents` bucket and its Storage policies exist. |
| Records show "Encrypted record" / can't decrypt | PMK missing on this device (reinstall clears SecureStore). Legacy seed data (`encryption_version = 0`) is plaintext; new uploads need `0006` + PMK from signup/seed. |
| Consent approve fails after signing | `0006_e2ee.sql` may not be applied (`record_key_grants` column missing). |
| Safety scan fails to save | Run `0007_clinical_safety.sql` so `clinical_safety_scans` exists. |
| Types out of sync after schema change | Re-run the type generation in step 9. |

---

## 11. Reset (start fresh)

To wipe your own demo data and re-seed:

```sql
-- run while authenticated (SQL editor uses the service role, so scope manually)
delete from public.graph_edges     where user_id = '<your-uuid>';
delete from public.graph_nodes     where user_id = '<your-uuid>';
delete from public.vault_records   where user_id = '<your-uuid>';
delete from public.vault_categories where user_id = '<your-uuid>';
delete from public.appointments    where user_id = '<your-uuid>';
delete from public.access_requests where user_id = '<your-uuid>';
delete from public.consent_tokens  where user_id = '<your-uuid>';
delete from public.security_logs   where user_id = '<your-uuid>';
delete from public.activity_log    where user_id = '<your-uuid>';
delete from public.doctors         where user_id = '<your-uuid>';
update public.profiles set seeded = false where id = '<your-uuid>';
-- then, signed in from the app, it will re-seed automatically.
```
