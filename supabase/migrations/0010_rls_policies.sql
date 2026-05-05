-- 0010_rls_policies.sql
-- B4a: defense-in-depth at the DB layer before HubSpot sync (PR-2).
--
-- Default posture for B4a: every table is service-role-only. Service-
-- role bypasses RLS, so every existing API route (which uses
-- getServiceClient()) keeps working unchanged. Anon and authenticated
-- roles get NO direct read access to any table — all reads flow
-- through API routes. This is the strongest version of "RBAC before
-- HubSpot": even if the API layer has a bug that exposes the anon
-- client, the DB layer denies the read.
--
-- Codex audit (May 2026) confirmed src/lib/supabase.ts exports the
-- anon client but nothing imports it; every API route uses
-- getServiceClient(). So default-deny anon is operationally safe.
--
-- B4b will:
--   - Pre-seed Supabase Auth users for the 4 personas
--   - Backfill profiles.auth_user_id (NULL after this migration)
--   - Replace the demo cookie with the Supabase JWT
--   - Tighten policies that currently say "service role only" to also
--     allow authenticated rows scoped by auth.uid() = profiles.auth_user_id

-- ============================================================
-- Add the auth-link column on profiles. NULL for now; B4b backfills.
-- ============================================================
alter table profiles
  add column if not exists auth_user_id uuid references auth.users(id) on delete set null;

create unique index if not exists profiles_auth_user_id_idx
  on profiles(auth_user_id)
  where auth_user_id is not null;

-- ============================================================
-- Enable RLS on every existing table.
-- ============================================================
alter table profiles            enable row level security;
alter table items               enable row level security;
alter table feedback            enable row level security;
alter table alerts              enable row level security;
alter table briefings           enable row level security;
alter table audit_log           enable row level security;
alter table accounts            enable row level security;
alter table account_people      enable row level security;
alter table crm_links           enable row level security;
alter table item_account_links  enable row level security;
alter table item_owner_recommendations enable row level security;
alter table deals               enable row level security;
alter table deal_tasks          enable row level security;
alter table reminder_events     enable row level security;

-- ============================================================
-- Service-role policies. Service role bypasses RLS by default in
-- Supabase, but we add explicit policies as belt-and-suspenders so
-- any future role-rename or RLS-bypass-disabled change is caught.
-- ============================================================

-- Helper: a single permissive policy per table for service role.
-- "to service_role" means the policy applies only when the JWT role
-- claim is service_role.

-- profiles
drop policy if exists profiles_service_role on profiles;
create policy profiles_service_role on profiles
  for all to service_role using (true) with check (true);

-- items
drop policy if exists items_service_role on items;
create policy items_service_role on items
  for all to service_role using (true) with check (true);

-- feedback
drop policy if exists feedback_service_role on feedback;
create policy feedback_service_role on feedback
  for all to service_role using (true) with check (true);

-- alerts
drop policy if exists alerts_service_role on alerts;
create policy alerts_service_role on alerts
  for all to service_role using (true) with check (true);

-- briefings
drop policy if exists briefings_service_role on briefings;
create policy briefings_service_role on briefings
  for all to service_role using (true) with check (true);

-- audit_log — governance trail; service-role-only is the right v0.1 stance.
drop policy if exists audit_log_service_role on audit_log;
create policy audit_log_service_role on audit_log
  for all to service_role using (true) with check (true);

-- accounts
drop policy if exists accounts_service_role on accounts;
create policy accounts_service_role on accounts
  for all to service_role using (true) with check (true);

-- account_people
drop policy if exists account_people_service_role on account_people;
create policy account_people_service_role on account_people
  for all to service_role using (true) with check (true);

-- crm_links
drop policy if exists crm_links_service_role on crm_links;
create policy crm_links_service_role on crm_links
  for all to service_role using (true) with check (true);

-- item_account_links
drop policy if exists item_account_links_service_role on item_account_links;
create policy item_account_links_service_role on item_account_links
  for all to service_role using (true) with check (true);

-- item_owner_recommendations
drop policy if exists item_owner_recommendations_service_role on item_owner_recommendations;
create policy item_owner_recommendations_service_role on item_owner_recommendations
  for all to service_role using (true) with check (true);

-- deals
drop policy if exists deals_service_role on deals;
create policy deals_service_role on deals
  for all to service_role using (true) with check (true);

-- deal_tasks
drop policy if exists deal_tasks_service_role on deal_tasks;
create policy deal_tasks_service_role on deal_tasks
  for all to service_role using (true) with check (true);

-- reminder_events
drop policy if exists reminder_events_service_role on reminder_events;
create policy reminder_events_service_role on reminder_events
  for all to service_role using (true) with check (true);

-- ============================================================
-- Anon and authenticated: NO direct policies in B4a. With RLS
-- enabled and zero matching policies, both roles are denied for
-- every operation. B4b will add scoped policies once auth.uid() is
-- populated via Supabase Auth.
-- ============================================================
