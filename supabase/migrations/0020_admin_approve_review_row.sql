-- 0020_admin_approve_review_row.sql
-- Order 5 BP-3 admin curation RPC.
--
-- Closes Codex BP-3 round-1 blockers #1 + #2: "approve" must actually
-- promote the resolver's candidate decision into canonical Sponsorship
-- state, AND admin must be able to override the resolver's chosen
-- brand / property before approval.
--
-- This RPC is the admin-side mirror of resolver_auto_link (migration
-- 0019). Both find-or-create a Sponsorship row and append the source
-- item, but:
--   - resolver_auto_link inserts a NEW resolver_review_queue row with
--     review_status='auto_linked'. Called from the BP-2 resolver agent
--     on high-confidence matches.
--   - admin_approve_review_row UPDATES an EXISTING pending review row
--     to status='approved', linking it to the sponsorship and
--     stamping the reviewer. Called from /api/entity-admin/review-
--     queue/[id] on admin Approve action.
--
-- The unique partial index resolver_review_queue_one_machine_decision_
-- per_item (migration 0019) only restricts pending + auto_linked rows.
-- Once admin approves, the row drops out of the unique scope so a new
-- resolver run can write a new pending decision if the item is
-- re-processed (which only happens via BP-6 backfill or manual admin
-- trigger; the forward-only cron's hasReviewRowForItem check skips
-- items with any pending / auto_linked row).

create or replace function admin_approve_review_row(
  p_review_id uuid,
  p_brand_id uuid,
  p_property_id uuid,
  p_reviewer_persona_id text
)
returns uuid
language plpgsql
as $$
declare
  v_source_item_id uuid;
  v_review_status text;
  v_sponsorship_id uuid;
begin
  -- (1) Lock the review row and validate it's pending.
  select source_item_id, review_status
  into v_source_item_id, v_review_status
  from resolver_review_queue
  where id = p_review_id
  for update;

  if v_review_status is null then
    raise exception 'admin_approve_review_row: review row % not found', p_review_id;
  end if;
  if v_review_status <> 'pending' then
    raise exception
      'admin_approve_review_row: review row % is not pending (status=%)',
      p_review_id, v_review_status;
  end if;
  if v_source_item_id is null then
    raise exception
      'admin_approve_review_row: review row % has no source_item_id (orphaned)',
      p_review_id;
  end if;

  -- (2) Find-or-create sponsorship — same logic as resolver_auto_link.
  --     Prefer active over rumored, then most recent created_at.
  --     Designation-agnostic (round-2 BP-2 important #1).
  select id into v_sponsorship_id
  from sponsorships
  where brand_id = p_brand_id
    and property_id = p_property_id
    and is_deleted = false
    and status in ('active', 'rumored')
  order by case status when 'active' then 0 else 1 end, created_at desc
  limit 1;

  if v_sponsorship_id is not null then
    -- Append source item (duplicate-free trigger handles idempotency).
    update sponsorships
    set source_item_ids = source_item_ids || v_source_item_id::uuid
    where id = v_sponsorship_id
      and not (v_source_item_id::uuid = any(source_item_ids));
  else
    -- Create new rumored sponsorship. Race-safe via the unique partial
    -- index on (brand_id, property_id, designation) where rumored.
    insert into sponsorships (
      brand_id, property_id, designation, status, source_item_ids
    )
    values (
      p_brand_id, p_property_id, 'unspecified', 'rumored',
      array[v_source_item_id]::uuid[]
    )
    on conflict (brand_id, property_id, designation)
      where status = 'rumored' and is_deleted = false
      do nothing
    returning id into v_sponsorship_id;

    if v_sponsorship_id is null then
      -- Another transaction beat us. Find it and append.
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
        set source_item_ids = source_item_ids || v_source_item_id::uuid
        where id = v_sponsorship_id
          and not (v_source_item_id::uuid = any(source_item_ids));
      end if;
    end if;
  end if;

  if v_sponsorship_id is null then
    raise exception
      'admin_approve_review_row: failed to find or create sponsorship for brand=% property=%',
      p_brand_id, p_property_id;
  end if;

  -- (3) Update the review row: stamp reviewer + canonical link.
  --     candidate_brand_id / candidate_property_id are overwritten with
  --     the admin's chosen values (which may differ from the resolver's
  --     candidates). is_sponsorship_event = true because approval
  --     implies the admin confirms this IS a sponsorship event.
  update resolver_review_queue
  set
    candidate_brand_id = p_brand_id,
    candidate_property_id = p_property_id,
    candidate_sponsorship_id = v_sponsorship_id,
    is_sponsorship_event = true,
    review_status = 'approved',
    reviewed_by_persona_id = p_reviewer_persona_id,
    reviewed_at = now()
  where id = p_review_id;

  return v_sponsorship_id;
end;
$$;

revoke all on function admin_approve_review_row(
  uuid, uuid, uuid, text
) from public;
grant execute on function admin_approve_review_row(
  uuid, uuid, uuid, text
) to service_role, postgres;
