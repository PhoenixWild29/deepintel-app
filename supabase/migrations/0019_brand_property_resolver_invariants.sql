-- 0019_brand_property_resolver_invariants.sql
-- Order 5 BP-2 invariants. Closes three Codex round-1 blockers on the
-- resolver wiring:
--
--   (B1) Audit-row partial state — auto-link paths could write a
--        canonical sponsorship change and silently fail the queue
--        write. Closed by an atomic RPC `resolver_auto_link` that
--        does the find-or-create-sponsorship + append source item +
--        write resolver_review_queue row in a single transaction.
--
--   (B2) Idempotency only checked review_status='pending'. Items
--        already auto_linked could be re-processed and produce
--        duplicate audit rows / re-runs. Closed by a partial unique
--        index on resolver_review_queue(source_item_id,
--        review_status) where status in ('pending', 'auto_linked'),
--        which makes "at most one pending and at most one auto_linked
--        per source_item_id" a DB-level invariant. App-level dedup
--        check now reads both statuses.
--
--   (B3) Empty canonical tables early-return skipped audit writes.
--        Closed in the application code (sponsorship-resolver.ts),
--        not in this migration — but the new unique index above
--        ensures concurrent runs still can't produce duplicates.
--
-- Also closes Codex round-1 importants 2, 3, 6 (concurrent rumored
-- duplicates; concurrent pending duplicates; status lifecycle ordering
-- in autoLinkSponsorship).

-- ============================================================================
-- Unique constraint on resolver_review_queue.
-- At most one row per (source_item_id, review_status) for the two
-- machine-written statuses. Human-written 'approved' / 'rejected' rows
-- can multiply over time (admin history); the resolver never writes
-- those values. Codex round-1 important #3 / blocker #2.
-- ============================================================================
create unique index if not exists resolver_review_queue_one_per_item_status
  on resolver_review_queue(source_item_id, review_status)
  where review_status in ('pending', 'auto_linked');

-- ============================================================================
-- Unique constraint on sponsorships for rumored rows.
-- BP-1 already enforces at-most-one active per (brand_id, property_id,
-- designation). Adding the same shape for rumored prevents concurrent
-- resolver runs from inserting duplicate rumored rows for the same
-- pair. Codex round-1 important #2.
-- ============================================================================
create unique index if not exists sponsorships_one_rumored_per_designation
  on sponsorships(brand_id, property_id, designation)
  where status = 'rumored' and is_deleted = false;

-- ============================================================================
-- resolver_auto_link RPC — atomic find-or-create-sponsorship + append
-- source item + write audit row. Returns the canonical sponsorship_id
-- (or NULL on internal failure). Codex round-1 blocker #1.
--
-- Behavior:
--   1. Try to find an existing active OR rumored sponsorship for
--      (brand_id, property_id, designation='unspecified'). Prefer
--      active over rumored. The resolver always creates rumored rows;
--      admin curation in BP-3 may transition them to active and may
--      refine designation. If admin has set a non-'unspecified'
--      designation on a row, the resolver treats that as a separate
--      relationship and creates its own rumored 'unspecified' row.
--   2. If found: append the item to source_item_ids. The append-only
--      duplicate-free trigger on sponsorships.source_item_ids handles
--      idempotency (no double-append).
--   3. If not found: insert a new rumored sponsorship. The new unique
--      index above blocks concurrent inserts; the ON CONFLICT branch
--      re-SELECTs the row another transaction inserted and appends to
--      that instead.
--   4. Write the resolver_review_queue audit row with status
--      'auto_linked' and the resolved sponsorship_id. ON CONFLICT DO
--      NOTHING handles the case where a prior auto_linked row already
--      exists (the application-side hasReviewRowForItem check should
--      catch this earlier, but DB enforcement is the load-bearing
--      guarantee).
--
-- Caller: src/lib/sponsorship-resolver.ts via supa.rpc('resolver_auto_link', ...).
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
  -- (1) Look for an existing active or rumored sponsorship in the
  -- 'unspecified' designation slot (the only designation the resolver
  -- writes). Active wins ties; otherwise newest first.
  select id into v_sponsorship_id
  from sponsorships
  where brand_id = p_brand_id
    and property_id = p_property_id
    and designation = 'unspecified'
    and is_deleted = false
    and status in ('active', 'rumored')
  order by case status when 'active' then 0 else 1 end, created_at desc
  limit 1;

  if v_sponsorship_id is not null then
    -- (2) Append. The duplicate-free + append-only trigger on
    -- source_item_ids handles re-appends and removal protection.
    update sponsorships
    set source_item_ids = source_item_ids || p_item_id::uuid
    where id = v_sponsorship_id
      and not (p_item_id::uuid = any(source_item_ids));
  else
    -- (3a) Create a new rumored sponsorship. Race-safe via ON CONFLICT
    -- on the new unique partial index.
    insert into sponsorships (
      brand_id, property_id, designation, status, source_item_ids
    )
    values (
      p_brand_id, p_property_id, 'unspecified', 'rumored',
      array[p_item_id]::uuid[]
    )
    on conflict do nothing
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

  -- (4) Write the audit row. ON CONFLICT handles the race where a
  -- prior auto_linked row already exists for this item (application
  -- side should have skipped via hasReviewRowForItem, but DB is the
  -- guarantee). Returning the sponsorship_id either way so the caller
  -- knows the canonical state of the world.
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
  )
  on conflict do nothing;

  return v_sponsorship_id;
end;
$$;

revoke all on function resolver_auto_link(
  uuid, uuid, uuid, text, numeric, numeric, boolean, text, text
) from public;
grant execute on function resolver_auto_link(
  uuid, uuid, uuid, text, numeric, numeric, boolean, text, text
) to service_role, postgres;
