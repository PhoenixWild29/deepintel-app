-- 0016_approve_strategy_version.sql
-- SD-3 of the Strategic Revenue Engine Order 3 series.
--
-- The atomic Reviewer approval primitive: archive the current canonical
-- and approve a target row in one transaction. Used by:
--
--   POST /api/strategy-admin/versions/[id]/approve
--
-- which handles BOTH transitions per Spec_Order_3 §2.3 + §4:
--   - draft       -> approved   (Reviewer promotes a new version)
--   - archived    -> approved   ("set as canonical" reverts to a prior version)
--
-- Why a Postgres function instead of two UPDATEs from the route:
-- migration 0015 enforces a unique partial index on status='approved'
-- so at-most-one canonical row is a DB-level invariant. A two-statement
-- approach would briefly hold two approved rows between the
-- approve-target and archive-prior statements, violating the index.
-- Doing both UPDATEs inside a plpgsql function with the archive first
-- keeps the index satisfied at every intermediate state. SELECT FOR
-- UPDATE on the prior canonical also serializes concurrent approvals
-- so two reviewers clicking at the same instant don't race.
--
-- Lifecycle CHECK constraints from 0015 are still enforced:
--   - approved row needs version_number, approver_persona_id, approved_at
--   - archived row needs archived_at
--   - version_number must match ^v[0-9]+\.[0-9]+$ when assigned
--   - version_number is unique when not null

create or replace function approve_strategy_version(
  p_target_id uuid,
  p_version_number text,
  p_approver_persona_id text,
  p_approval_notes text
) returns uuid
language plpgsql
as $$
declare
  v_now timestamptz := now();
  v_target_status text;
  v_prior_canonical_id uuid;
begin
  -- Lock the target row first; if it doesn't exist or is already
  -- approved (the current canonical), bail with a clear error.
  select status
    into v_target_status
    from strategy_versions
    where id = p_target_id
    for update;

  if v_target_status is null then
    raise exception 'strategy_versions row % not found', p_target_id
      using errcode = 'P0002';
  end if;

  if v_target_status = 'approved' then
    raise exception 'strategy_versions row % is already the current canonical', p_target_id
      using errcode = '22000';
  end if;

  if v_target_status not in ('draft', 'archived') then
    raise exception 'strategy_versions row % has unexpected status %', p_target_id, v_target_status
      using errcode = '22000';
  end if;

  -- Lock the current canonical (if any) so a concurrent approval
  -- can't slip between the archive and approve steps.
  select id
    into v_prior_canonical_id
    from strategy_versions
    where status = 'approved'
    for update;

  -- Archive the current canonical FIRST. This frees the
  -- one-approved-row unique partial index slot before the target row
  -- claims it, so the index is never violated mid-transaction.
  if v_prior_canonical_id is not null then
    update strategy_versions
      set status = 'archived',
          archived_at = v_now
      where id = v_prior_canonical_id;
  end if;

  -- Promote the target to approved. version_number, approver,
  -- approved_at all stamped fresh per the lifecycle CHECK.
  -- archived_at is cleared on the (rare) revert-from-archived path
  -- so the row no longer claims to be archived.
  update strategy_versions
    set status = 'approved',
        version_number = p_version_number,
        approver_persona_id = p_approver_persona_id,
        approval_notes = p_approval_notes,
        approved_at = v_now,
        archived_at = null
    where id = p_target_id;

  return p_target_id;
end;
$$;

-- Service-role only. RLS on strategy_versions is service-role-only
-- already (0015), so this function is only callable through the
-- service-role client. Belt-and-suspenders: revoke from public,
-- then explicitly grant execute to service_role and postgres
-- (Codex SD-3 #1 — without the explicit grant, Supabase RPC calls
-- could fail with "permission denied for function" even for
-- authorized reviewers, because revoking from public removes the
-- default Postgres EXECUTE grant).
revoke all on function approve_strategy_version(uuid, text, text, text) from public;
grant execute on function approve_strategy_version(uuid, text, text, text) to service_role, postgres;

-- Metadata-only list for the SD-3 history view. Supabase-js's `select`
-- DSL has no way to project length(text) — column aliases just rename.
-- A SQL function returns the trimmed column set including a computed
-- rendered_markdown_length so the wire payload never carries the
-- markdown body for list rows.
create or replace function list_strategy_versions_summary()
returns table (
  id uuid,
  version_number text,
  status text,
  author_persona_id text,
  approver_persona_id text,
  agent_correlation_id uuid,
  approval_notes text,
  approved_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz,
  rendered_markdown_length integer
)
language sql
stable
as $$
  select
    id,
    version_number,
    status,
    author_persona_id,
    approver_persona_id,
    agent_correlation_id,
    approval_notes,
    approved_at,
    archived_at,
    created_at,
    length(rendered_markdown) as rendered_markdown_length
  from strategy_versions
  order by created_at desc
  limit 200;
$$;

-- Same Codex SD-3 #2 fix as the approval function: explicit grants
-- after the revoke so Supabase RPC actually succeeds for the
-- service_role client.
revoke all on function list_strategy_versions_summary() from public;
grant execute on function list_strategy_versions_summary() to service_role, postgres;
