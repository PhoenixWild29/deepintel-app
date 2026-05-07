-- 0013_oversight_flags.sql
-- SO-1 of the Strategic Revenue Engine Order 2 series.
--
-- The Strategy Oversight Agent emits structured flags when a generated
-- artifact (Implementation.md or Outreach.mds) makes a claim that
-- doesn't ground in the source content (Strategy.md, prospect signal,
-- or Comms History). Per Spec_Order_2 §2.2, severity is high/medium/
-- low and drives whether the flag blocks approval (SO-3 will gate the
-- approval Send button on resolved high flags).
--
-- Schema discipline mirrors comms_history (0012):
--   - account_id and item_id are nullable FKs with ON DELETE SET NULL
--     so flag history outlives accounts/items being pruned. Forensics
--     traceable through correlation_id + source_correlation_id even
--     after upstream rows are gone.
--   - persona_id (resolved_by) ON DELETE SET NULL so a Reviewer being
--     re-seeded doesn't blow away historical flag-resolution attribution.
--   - All semantically meaningful text columns get non-empty CHECK
--     constraints so a malformed insert can't poison the flag store.
--
-- RE-3a chain-by-construction: source_result_hash is NOT NULL with a
-- 16-hex CHECK. The agent only runs after a successful generation, and
-- successful Implementation/Outreach artifacts always have a result_hash
-- (RE-3a). A flag without a source hash would break the forensic chain;
-- DB-side enforcement makes that state unreachable even via direct
-- service-role inserts.
--
-- Codex SO-1 plan-only review tighteners applied:
--   - source_result_hash NOT NULL (was nullable in plan)
--   - source_grounded_against and explanation non-empty CHECKs
--     (was only on quoted_claim in plan)
--   - status, severity, source_artifact all CHECK-constrained against
--     their canonical value sets
--
-- A new oversight_correlation_id (fresh randomUUID per agent run) is
-- shared across all flags from the same pass, so "show me every flag
-- the oversight emitted on run X" is a single-index lookup.
-- source_correlation_id points at the generation event being graded;
-- the two are separate UUIDs (Codex tightener — derived IDs would
-- complicate DB typing).

create table if not exists oversight_flags (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid references accounts(id) on delete set null,
  item_id uuid references items(id) on delete set null,
  source_artifact text not null,
  source_correlation_id uuid not null,
  source_result_hash text not null,
  severity text not null,
  quoted_claim text not null,
  source_grounded_against text not null,
  explanation text not null,
  status text not null default 'open',
  resolved_by_persona_id text references profiles(user_id) on delete set null,
  resolved_reason text,
  resolved_at timestamptz,
  oversight_correlation_id uuid not null,
  created_at timestamptz default now()
);

-- Drop-then-add for every CHECK so the migration is idempotent across
-- re-runs (matches the pattern from 0012_comms_history.sql).

alter table oversight_flags
  drop constraint if exists oversight_flags_source_artifact_check;
alter table oversight_flags
  add constraint oversight_flags_source_artifact_check
  check (source_artifact in ('implementation', 'outreach'));

alter table oversight_flags
  drop constraint if exists oversight_flags_severity_check;
alter table oversight_flags
  add constraint oversight_flags_severity_check
  check (severity in ('high', 'medium', 'low'));

alter table oversight_flags
  drop constraint if exists oversight_flags_status_check;
alter table oversight_flags
  add constraint oversight_flags_status_check
  check (status in ('open', 'acknowledged', 'escalated', 'regenerated'));

alter table oversight_flags
  drop constraint if exists oversight_flags_source_result_hash_check;
alter table oversight_flags
  add constraint oversight_flags_source_result_hash_check
  check (source_result_hash ~ '^[0-9a-f]{16}$');

alter table oversight_flags
  drop constraint if exists oversight_flags_quoted_claim_nonempty;
alter table oversight_flags
  add constraint oversight_flags_quoted_claim_nonempty
  check (length(trim(quoted_claim)) > 0);

alter table oversight_flags
  drop constraint if exists oversight_flags_source_grounded_against_nonempty;
alter table oversight_flags
  add constraint oversight_flags_source_grounded_against_nonempty
  check (length(trim(source_grounded_against)) > 0);

alter table oversight_flags
  drop constraint if exists oversight_flags_explanation_nonempty;
alter table oversight_flags
  add constraint oversight_flags_explanation_nonempty
  check (length(trim(explanation)) > 0);

-- Indexes for the SO-2 reader path and SO-3 forensic queries.
create index if not exists oversight_flags_item_idx
  on oversight_flags(item_id, status, severity, created_at desc);

create index if not exists oversight_flags_account_idx
  on oversight_flags(account_id, status, severity, created_at desc)
  where account_id is not null;

create index if not exists oversight_flags_oversight_correlation_idx
  on oversight_flags(oversight_correlation_id);

create index if not exists oversight_flags_source_correlation_idx
  on oversight_flags(source_correlation_id);

-- B4a posture: RLS on, service-role-only.
alter table oversight_flags enable row level security;
drop policy if exists oversight_flags_service_role on oversight_flags;
create policy oversight_flags_service_role on oversight_flags
  for all to service_role using (true) with check (true);
