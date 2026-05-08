-- 0014_regenerated_artifacts.sql
-- SO-3b: artifact archive table for the Strategy Oversight Agent's
-- Regenerate action.
--
-- Per Spec_Order_2 §2.3 + §5: "Regenerate preserves the original. The
-- artifact that triggered the flag is moved to audit storage; the
-- regenerated version becomes current. Both are joinable by
-- correlation ID."
--
-- audit_log is metadata-only by contract (CH-1 / SO-1 /SO-2). This
-- table stores the verbatim original markdown so a Reviewer can later
-- inspect what the agent flagged before the artifact was discarded.
--
-- Schema discipline mirrors comms_history (0012) and oversight_flags
-- (0013):
--   - account_id / item_id / persona_id / triggering_flag_id are
--     nullable FKs with ON DELETE SET NULL so the archive outlives
--     accounts, items, personas being re-seeded, and the originating
--     flag row being pruned.
--   - source_result_hash is NOT NULL with the 16-hex CHECK from RE-3a
--     because the archive only fires on a successful generation that
--     had a hash. A null hash would break forensic chains.
--   - new_result_hash + new_correlation_id are stamped onto the
--     archive row AFTER successful re-generation (Codex SO-3b
--     tightener — direct lineage on the archive row instead of
--     reconstructing it from audit_log JSON via regeneration_correlation_id).
--   - Codex SO-3b idempotency tightener: unique PARTIAL index on
--     triggering_flag_id where it is non-null. A second concurrent
--     regenerate for the same flag hits a unique-violation and the
--     route returns 409 before burning a duplicate LLM call.

create table if not exists regenerated_artifacts (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid references accounts(id) on delete set null,
  item_id uuid references items(id) on delete set null,
  source_artifact text not null,
  source_correlation_id uuid not null,
  source_result_hash text not null,
  markdown text not null,
  triggering_flag_id uuid references oversight_flags(id) on delete set null,
  regenerated_by_persona_id text references profiles(user_id) on delete set null,
  regeneration_correlation_id uuid not null,
  regenerated_at timestamptz default now(),
  -- Stamped after successful re-generation; null until then.
  new_correlation_id uuid,
  new_result_hash text
);

-- CHECK constraints. Drop-then-add for idempotency across re-runs.

alter table regenerated_artifacts
  drop constraint if exists regenerated_artifacts_source_artifact_check;
alter table regenerated_artifacts
  add constraint regenerated_artifacts_source_artifact_check
  check (source_artifact in ('implementation', 'outreach'));

alter table regenerated_artifacts
  drop constraint if exists regenerated_artifacts_source_result_hash_check;
alter table regenerated_artifacts
  add constraint regenerated_artifacts_source_result_hash_check
  check (source_result_hash ~ '^[0-9a-f]{16}$');

alter table regenerated_artifacts
  drop constraint if exists regenerated_artifacts_new_result_hash_check;
alter table regenerated_artifacts
  add constraint regenerated_artifacts_new_result_hash_check
  check (new_result_hash is null or new_result_hash ~ '^[0-9a-f]{16}$');

alter table regenerated_artifacts
  drop constraint if exists regenerated_artifacts_markdown_nonempty;
alter table regenerated_artifacts
  add constraint regenerated_artifacts_markdown_nonempty
  check (length(trim(markdown)) > 0);

-- Codex SO-3b tightener: unique partial index on triggering_flag_id
-- gives us idempotency at the DB layer. A second concurrent regenerate
-- for the same flag is rejected before archive insertion (and therefore
-- before any LLM call). The "where triggering_flag_id is not null"
-- partial scope leaves the column nullable for SET NULL on flag delete.
create unique index if not exists regenerated_artifacts_triggering_flag_once_idx
  on regenerated_artifacts(triggering_flag_id)
  where triggering_flag_id is not null;

create index if not exists regenerated_artifacts_item_idx
  on regenerated_artifacts(item_id, regenerated_at desc)
  where item_id is not null;

create index if not exists regenerated_artifacts_account_idx
  on regenerated_artifacts(account_id, regenerated_at desc)
  where account_id is not null;

create index if not exists regenerated_artifacts_regeneration_correlation_idx
  on regenerated_artifacts(regeneration_correlation_id);

create index if not exists regenerated_artifacts_source_correlation_idx
  on regenerated_artifacts(source_correlation_id);

-- B4a posture: RLS on, service-role-only.
alter table regenerated_artifacts enable row level security;
drop policy if exists regenerated_artifacts_service_role on regenerated_artifacts;
create policy regenerated_artifacts_service_role on regenerated_artifacts
  for all to service_role using (true) with check (true);
