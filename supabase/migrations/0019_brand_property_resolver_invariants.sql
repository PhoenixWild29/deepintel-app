-- 0019_brand_property_resolver_invariants.sql
-- Order 5 BP-2 invariants. Closes Codex round-1 + round-2 review:
--
--   round-1 blockers:
--     (B1) Audit-row partial state — auto-link paths could write a
--          canonical sponsorship change and silently fail the queue
--          write. Closed by the atomic `resolver_auto_link` RPC.
--     (B2) Idempotency only checked review_status='pending'. Items
--          already auto_linked could be re-processed. Closed by a
--          partial unique index on resolver_review_queue.
--     (B3) Empty canonical tables early-return skipped audit writes.
--          Closed in application code (sponsorship-resolver.ts).
--
--   round-2 importants:
--     (I1) RPC restricted SELECT to designation='unspecified', missing
--          existing curated sponsorships with named designations. Fixed
--          by dropping the designation filter from the SELECT — the
--          resolver now appends to any existing active or rumored
--          relationship for the (brand, property) pair. INSERT path
--          still creates designation='unspecified' (admin curates).
--     (I2) (source_item_id, review_status) unique allowed both pending
--          AND auto_linked for the same item. Tightened to just
--          source_item_id (with WHERE clause) — at most one machine-
--          written row per item.
--     (I5) Unique index could fail on environments with round-1
--          duplicates. Defensive DELETE / soft-DELETE cleanups run
--          before the indexes build.
--     nit #1: ON CONFLICT had no explicit target. Now targets the
--          specific partial indexes.
--
-- Audit-row race: with the tightened unique, two concurrent RPC calls
-- on the same item will race at the audit INSERT. The losing
-- transaction's audit insert raises a unique-violation (no ON CONFLICT
-- on the audit insert) and the entire RPC transaction rolls back,
-- including the sponsorship change. The winner's audit + sponsorship
-- change both persist. Race-safe.

-- ============================================================================
-- Defensive cleanup #1: duplicate resolver_review_queue rows.
-- Required before the tightened unique index can build on environments
-- that applied earlier iterations of this migration.
--
-- Keeper order: AUTO_LINKED rows beat pending rows (an auto_linked
-- decision is more informative than a pending one — Codex round-3
-- important #1). Within the same status, earliest created_at wins.
-- Approved / rejected rows (human verbs) are never touched by this
-- cleanup or by the unique index.
--
-- DELETE rather than soft-delete because resolver_review_queue has no
-- is_deleted column; pre-cleanup audit history is captured aggregate-
-- only in audit_log batches that ran while duplicates existed.
-- ============================================================================
delete from resolver_review_queue
where id in (
  select id from (
    select id,
      row_number() over (
        partition by source_item_id
        order by
          case review_status when 'auto_linked' then 0 else 1 end,
          created_at, id
      ) as rn
    from resolver_review_queue
    where review_status in ('pending', 'auto_linked')
  ) ranked
  where rn > 1
);

-- ============================================================================
-- Defensive cleanup #2: duplicate rumored sponsorship rows.
-- Codex round-3 important #2: soft-deleting duplicates without merging
-- their source_item_ids into the surviving row dropped provenance.
-- Fix: two-step cleanup. First, merge each duplicate group's combined
-- source_item_ids (deduplicated) into the keeper row. Then soft-delete
-- the duplicates.
--
-- Keeper per (brand, property, designation) group is the earliest
-- created_at, tiebreak by id. Soft-delete preserves the row for
-- forensic queries; the canonical post-cleanup state has one rumored
-- row per group carrying all the historical provenance.
-- ============================================================================

-- Step (a): merge source_item_ids across the duplicate group into the keeper.
with dup_groups as (
  select
    brand_id, property_id, designation,
    (array_agg(id order by created_at, id))[1] as keeper_id
  from sponsorships
  where status = 'rumored' and is_deleted = false
  group by brand_id, property_id, designation
  having count(*) > 1
),
merged as (
  select
    dg.keeper_id,
    array_agg(distinct item_id order by item_id) as merged_ids
  from dup_groups dg
  join sponsorships s
    on s.brand_id = dg.brand_id
    and s.property_id = dg.property_id
    and s.designation = dg.designation
    and s.status = 'rumored'
    and s.is_deleted = false
  cross join lateral unnest(s.source_item_ids) as item_id
  group by dg.keeper_id
)
update sponsorships
set source_item_ids = m.merged_ids,
    updated_at = now()
from merged m
where sponsorships.id = m.keeper_id;

-- Step (b): soft-delete the non-keeper duplicates.
update sponsorships s
set is_deleted = true,
    updated_at = now()
from (
  select id,
    row_number() over (
      partition by brand_id, property_id, designation
      order by created_at, id
    ) as rn
  from sponsorships
  where status = 'rumored' and is_deleted = false
) ranked
where s.id = ranked.id and ranked.rn > 1;

-- ============================================================================
-- Unique constraint on resolver_review_queue.
-- At most ONE machine-written row per source_item_id, regardless of
-- whether the resolver picked 'pending' or 'auto_linked'. Codex
-- round-2 important #2: prior (source_item_id, review_status) shape
-- allowed both statuses to coexist; concurrent runs could race into
-- different statuses for the same item.
-- ============================================================================
drop index if exists resolver_review_queue_one_per_item_status;
create unique index if not exists resolver_review_queue_one_machine_decision_per_item
  on resolver_review_queue(source_item_id)
  where review_status in ('pending', 'auto_linked');

-- ============================================================================
-- Unique constraint on sponsorships for rumored rows. BP-1 already
-- enforces at-most-one active per (brand, property, designation).
-- Adding the same shape for rumored prevents concurrent resolver runs
-- from inserting duplicate rumored rows for the same triple.
-- ============================================================================
create unique index if not exists sponsorships_one_rumored_per_designation
  on sponsorships(brand_id, property_id, designation)
  where status = 'rumored' and is_deleted = false;

-- ============================================================================
-- resolver_auto_link RPC — atomic find-or-create-sponsorship + append
-- source item + write audit row. Returns the canonical sponsorship_id
-- (or NULL when the find/create path failed to land on a sponsorship).
--
-- Behavior:
--   1. Find an existing active OR rumored sponsorship for
--      (brand_id, property_id), regardless of designation. Codex
--      round-2 important #1: prior 'designation=unspecified' filter
--      missed existing curated relationships. Active wins ties;
--      otherwise newest created_at first.
--      Known limitation (Codex round-3 nit): if multiple active
--      sponsorships exist for the same (brand, property) with
--      different designations, this attaches to the newest active row
--      regardless of which designation the item is actually about.
--      Admin curation in BP-3 can re-route a misattributed item to
--      the correct sponsorship.
--   2. If found: append the item to source_item_ids. The append-only
--      duplicate-free trigger handles idempotency.
--   3. If not found: insert a new rumored sponsorship with designation
--      'unspecified'. Race-safe via ON CONFLICT on the rumored unique
--      index. ON CONFLICT branch re-SELECTs the row another transaction
--      inserted and appends to that.
--   4. Codex round-3 blocker #1: if step 1-3 left v_sponsorship_id
--      null (no existing row found AND insert returned no id AND
--      re-SELECT found no row — a triple failure that can only happen
--      on a race where another transaction inserted then rolled back),
--      RETURN null WITHOUT writing the audit row. An auto_linked audit
--      row with candidate_sponsorship_id=null is a structurally
--      inconsistent decision and we refuse to write it.
--   5. Write the resolver_review_queue audit row with status
--      'auto_linked'. NO ON CONFLICT — a unique-violation on this row
--      surfaces as a Postgres error (code 23505) to the caller. The
--      Postgres RPC transaction rolls back the sponsorship change too,
--      so the audit-row race is clean. Codex round-3 blocker #2: prior
--      blanket EXCEPTION block silently swallowed unexpected unique
--      violations elsewhere; removed so unexpected violations surface
--      as actual errors (which the supabase-js client maps to error.code).
-- ============================================================================
create or replace function resolver_auto_link(
  p_brand_id uuid,
  p_property_id uuid,
  p_item_id uuid,
  p_correlation_id text,
  p_brand_confidence numeric,
  p_property_confidence numeric,
  p_used_llm boolean,
  p_brand_rationale text,
  p_property_rationale text
)
returns uuid
language plpgsql
as $$
declare
  v_sponsorship_id uuid;
begin
  -- (1) Find existing active or rumored sponsorship for the brand-
  -- property pair, regardless of designation. Codex round-2 important
  -- #1: prior version filtered to designation='unspecified' and missed
  -- existing curated relationships.
  select id into v_sponsorship_id
  from sponsorships
  where brand_id = p_brand_id
    and property_id = p_property_id
    and is_deleted = false
    and status in ('active', 'rumored')
  order by case status when 'active' then 0 else 1 end, created_at desc
  limit 1;

  if v_sponsorship_id is not null then
    -- (2) Append. The append-only + duplicate-free trigger handles
    -- re-runs.
    update sponsorships
    set source_item_ids = source_item_ids || p_item_id::uuid
    where id = v_sponsorship_id
      and not (p_item_id::uuid = any(source_item_ids));
  else
    -- (3a) Create a new rumored sponsorship. Explicit conflict target
    -- per Codex round-2 nit #1.
    insert into sponsorships (
      brand_id, property_id, designation, status, source_item_ids
    )
    values (
      p_brand_id, p_property_id, 'unspecified', 'rumored',
      array[p_item_id]::uuid[]
    )
    on conflict (brand_id, property_id, designation)
      where status = 'rumored' and is_deleted = false
      do nothing
    returning id into v_sponsorship_id;

    if v_sponsorship_id is null then
      -- (3b) Another transaction beat us to the insert. Find it and
      -- append to it.
      select id into v_sponsorship_id
      from sponsorships
      where brand_id = p_brand_id
        and property_id = p_property_id
        and designation = 'unspecified'
        and is_deleted = false
        and status = 'rumored'
      limit 1;

      if v_sponsorship_id is not null then
        update sponsorships
        set source_item_ids = source_item_ids || p_item_id::uuid
        where id = v_sponsorship_id
          and not (p_item_id::uuid = any(source_item_ids));
      end if;
    end if;
  end if;

  -- (4) Guard against the triple-failure case: no existing row, INSERT
  -- returned no id, and re-SELECT found nothing. Refuse to write an
  -- auto_linked audit row with candidate_sponsorship_id=null — that's
  -- structurally inconsistent. Codex round-3 blocker #1.
  if v_sponsorship_id is null then
    return null;
  end if;

  -- (5) Write the audit row. No ON CONFLICT, no EXCEPTION wrap —
  -- a unique-violation on this insert surfaces as a Postgres error
  -- (code 23505) to the caller; the RPC transaction rolls back the
  -- sponsorship change too. Codex round-3 blocker #2: prior blanket
  -- EXCEPTION block swallowed unexpected unique violations.
  insert into resolver_review_queue (
    source_item_id,
    candidate_brand_id,
    candidate_property_id,
    candidate_sponsorship_id,
    brand_match_confidence,
    property_match_confidence,
    resolver_used_llm,
    llm_rationale_brand,
    llm_rationale_property,
    is_sponsorship_event,
    review_status,
    resolver_correlation_id
  ) values (
    p_item_id,
    p_brand_id,
    p_property_id,
    v_sponsorship_id,
    p_brand_confidence,
    p_property_confidence,
    p_used_llm,
    nullif(p_brand_rationale, ''),
    nullif(p_property_rationale, ''),
    true,
    'auto_linked',
    p_correlation_id
  );

  return v_sponsorship_id;
end;
$$;

revoke all on function resolver_auto_link(
  uuid, uuid, uuid, text, numeric, numeric, boolean, text, text
) from public;
grant execute on function resolver_auto_link(
  uuid, uuid, uuid, text, numeric, numeric, boolean, text, text
) to service_role, postgres;
