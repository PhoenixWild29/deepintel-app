-- Migration 0022 — BP-6 round-2 blocker #2.
--
-- Replaces admin_approve_review_row so it can promote BP-6 deal-
-- candidate review rows (source_item_id = NULL, candidate_deal_id
-- non-NULL) in addition to the BP-2 item-candidate rows it already
-- handled.
--
-- Promotion shape:
--   - Item-candidate (BP-2): appends v_source_item_id into the
--     find-or-created sponsorship's source_item_ids array. Sponsorship
--     deal_id is left untouched.
--   - Deal-candidate (BP-6): sets the find-or-created sponsorship's
--     deal_id to v_candidate_deal_id. No source_item_id append, since
--     there is no source item for a deal-candidate row.
--
-- New invariants enforced here:
--   - Exactly one of {source_item_id, candidate_deal_id} non-null on
--     the review row (mirrors the round-1 migration 0021 CHECK
--     constraint, re-enforced inside the RPC so a future schema drift
--     can't quietly let through both/neither).
--   - Cross-sponsorship conflict: if the find-or-created sponsorship
--     already has a non-NULL deal_id that DIFFERS from the candidate
--     deal_id, refuse to overwrite. Admin must reject this review or
--     pick a Brand × Property pair without an existing deal link.
--     Parallel in spirit to the existing cross-sponsorship source-item
--     attribution check.
--
-- Posture is additive — no existing approval semantics change for
-- BP-2 item rows. The function signature is unchanged, so the BP-3
-- API route and admin UI continue to call it without modification.
--
-- Also tightens migration 0021's "has source" CHECK from OR to XOR:
-- a queue row must carry exactly ONE of source_item_id /
-- candidate_deal_id. The OR version permitted a row with both
-- (which the new RPC would reject anyway); the XOR version closes
-- the defense-in-depth gap at the table level so a future code path
-- can't quietly create an ambiguous row.

alter table resolver_review_queue
  drop constraint if exists resolver_review_queue_has_source_check;
alter table resolver_review_queue
  add constraint resolver_review_queue_has_source_check
  check (
    (source_item_id is not null and candidate_deal_id is null)
    or (source_item_id is null and candidate_deal_id is not null)
  );

create or replace function admin_approve_review_row(
  p_review_id uuid,
  p_override_brand_id uuid,
  p_override_property_id uuid,
  p_reviewer_persona_id text
)
returns uuid
language plpgsql
as $$
declare
  v_source_item_id uuid;
  v_candidate_deal_id uuid;
  v_candidate_brand_id uuid;
  v_candidate_property_id uuid;
  v_final_brand_id uuid;
  v_final_property_id uuid;
  v_sponsorship_id uuid;
  v_existing_deal_id uuid;
  v_other_sponsorship_id uuid;
  v_overrode_brand boolean;
  v_overrode_property boolean;
begin
  -- (1) Lock the pending row. Round-2 BP-3 blocker #1 lock predicate.
  -- BP-6 round-2 blocker #2: also pulls candidate_deal_id so the
  -- promotion branch can dispatch on it.
  select source_item_id, candidate_deal_id, candidate_brand_id, candidate_property_id
  into v_source_item_id, v_candidate_deal_id, v_candidate_brand_id, v_candidate_property_id
  from resolver_review_queue
  where id = p_review_id
    and review_status = 'pending'
  for update;

  if not found then
    raise exception
      'admin_approve_review_row: review row % is not pending or does not exist',
      p_review_id;
  end if;

  -- Exactly-one-source invariant. Mirrors migration 0021's CHECK
  -- constraint at the DB level; re-checked here for defense-in-depth
  -- so a future schema relaxation can't quietly let a both-null or
  -- both-non-null row reach approval.
  if v_source_item_id is null and v_candidate_deal_id is null then
    raise exception
      'admin_approve_review_row: review row % has neither source_item_id nor candidate_deal_id (orphaned)',
      p_review_id;
  end if;
  if v_source_item_id is not null and v_candidate_deal_id is not null then
    raise exception
      'admin_approve_review_row: review row % has both source_item_id and candidate_deal_id; only one is allowed',
      p_review_id;
  end if;

  -- (2) Compute final brand/property under lock — unchanged from
  -- BP-3 round-2 important #1.
  v_final_brand_id := coalesce(p_override_brand_id, v_candidate_brand_id);
  v_final_property_id := coalesce(p_override_property_id, v_candidate_property_id);
  if v_final_brand_id is null or v_final_property_id is null then
    raise exception
      'admin_approve_review_row: approve requires both brand_id and property_id (provide override or ensure row has candidates)';
  end if;
  v_overrode_brand :=
    p_override_brand_id is not null
    and p_override_brand_id is distinct from v_candidate_brand_id;
  v_overrode_property :=
    p_override_property_id is not null
    and p_override_property_id is distinct from v_candidate_property_id;

  -- (2.5) Soft-delete guard with FOR SHARE locks — BP-3 round-4 fix.
  declare
    v_brand_active boolean;
    v_property_active boolean;
  begin
    select not is_deleted into v_brand_active
    from brands
    where id = v_final_brand_id
    for share;
    if v_brand_active is null or not v_brand_active then
      raise exception
        'admin_approve_review_row: brand % is missing or soft-deleted; cannot approve',
        v_final_brand_id;
    end if;

    select not is_deleted into v_property_active
    from properties
    where id = v_final_property_id
    for share;
    if v_property_active is null or not v_property_active then
      raise exception
        'admin_approve_review_row: property % is missing or soft-deleted; cannot approve',
        v_final_property_id;
    end if;
  end;

  -- (3) Find-or-create sponsorship — designation-agnostic, active wins.
  select id, deal_id into v_sponsorship_id, v_existing_deal_id
  from sponsorships
  where brand_id = v_final_brand_id
    and property_id = v_final_property_id
    and is_deleted = false
    and status in ('active', 'rumored')
  order by case status when 'active' then 0 else 1 end, created_at desc
  limit 1;

  -- BP-6 deal-candidate cross-link conflict. If the find-or-created
  -- sponsorship already carries a different non-NULL deal_id and the
  -- candidate is also a deal, refuse to overwrite. Same admin remedy
  -- as the source-item conflict below: reject this review, or pick a
  -- Brand × Property pair without an existing deal link.
  if v_candidate_deal_id is not null
     and v_sponsorship_id is not null
     and v_existing_deal_id is not null
     and v_existing_deal_id <> v_candidate_deal_id then
    raise exception
      'admin_approve_review_row: sponsorship % already links deal % for brand=% property=%; cannot rebind to deal %',
      v_sponsorship_id, v_existing_deal_id, v_final_brand_id, v_final_property_id, v_candidate_deal_id;
  end if;

  if v_sponsorship_id is not null then
    -- (3a) Append the source item (BP-2 path) OR set deal_id (BP-6
    -- path). Only one of the two is non-null per the invariant above.
    if v_source_item_id is not null then
      update sponsorships
      set source_item_ids = source_item_ids || v_source_item_id::uuid
      where id = v_sponsorship_id
        and not (v_source_item_id::uuid = any(source_item_ids));
    else
      -- v_candidate_deal_id is non-null. Set deal_id only if currently
      -- NULL (we already raised above when a conflicting non-null was
      -- present); a same-value re-set is a no-op.
      update sponsorships
      set deal_id = v_candidate_deal_id
      where id = v_sponsorship_id
        and (deal_id is null or deal_id = v_candidate_deal_id);
    end if;
  else
    -- (3b) Create the rumored row. BP-6 deal-candidate path also seeds
    -- deal_id at insert time. The on-conflict path re-fetches and
    -- updates (same branch logic as 3a).
    insert into sponsorships (
      brand_id, property_id, designation, status, source_item_ids, deal_id
    )
    values (
      v_final_brand_id,
      v_final_property_id,
      'unspecified',
      'rumored',
      case when v_source_item_id is not null
           then array[v_source_item_id]::uuid[]
           else array[]::uuid[]
      end,
      v_candidate_deal_id
    )
    on conflict (brand_id, property_id, designation)
      where status = 'rumored' and is_deleted = false
      do nothing
    returning id into v_sponsorship_id;

    if v_sponsorship_id is null then
      select id, deal_id into v_sponsorship_id, v_existing_deal_id
      from sponsorships
      where brand_id = v_final_brand_id
        and property_id = v_final_property_id
        and designation = 'unspecified'
        and is_deleted = false
        and status = 'rumored'
      limit 1;

      if v_sponsorship_id is not null then
        if v_candidate_deal_id is not null
           and v_existing_deal_id is not null
           and v_existing_deal_id <> v_candidate_deal_id then
          raise exception
            'admin_approve_review_row: sponsorship % already links deal % for brand=% property=%; cannot rebind to deal %',
            v_sponsorship_id, v_existing_deal_id, v_final_brand_id, v_final_property_id, v_candidate_deal_id;
        end if;
        if v_source_item_id is not null then
          update sponsorships
          set source_item_ids = source_item_ids || v_source_item_id::uuid
          where id = v_sponsorship_id
            and not (v_source_item_id::uuid = any(source_item_ids));
        elsif v_candidate_deal_id is not null then
          update sponsorships
          set deal_id = v_candidate_deal_id
          where id = v_sponsorship_id
            and (deal_id is null or deal_id = v_candidate_deal_id);
        end if;
      end if;
    end if;
  end if;

  if v_sponsorship_id is null then
    raise exception
      'admin_approve_review_row: failed to find or create sponsorship for brand=% property=%',
      v_final_brand_id, v_final_property_id;
  end if;

  -- (4) Cross-sponsorship source-item attribution check — unchanged
  -- BP-3 round-2 blocker #2 behavior, item path only. Skipped for
  -- deal-candidate rows where v_source_item_id is null (no source
  -- item to cross-check; deal cross-link conflict was already
  -- enforced above).
  if v_source_item_id is not null then
    select s.id into v_other_sponsorship_id
    from sponsorships s
    where array[v_source_item_id]::uuid[] && s.source_item_ids
      and s.is_deleted = false
      and s.id <> v_sponsorship_id
    limit 1;

    if v_other_sponsorship_id is not null then
      raise exception
        'admin_approve_review_row: source item % is already attributed to sponsorship %; cannot also attribute to %',
        v_source_item_id, v_other_sponsorship_id, v_sponsorship_id;
    end if;
  end if;

  -- (5) Update the review row.
  update resolver_review_queue
  set
    candidate_brand_id = v_final_brand_id,
    candidate_property_id = v_final_property_id,
    candidate_sponsorship_id = v_sponsorship_id,
    is_sponsorship_event = true,
    review_status = 'approved',
    reviewed_by_persona_id = p_reviewer_persona_id,
    reviewed_at = now()
  where id = p_review_id;

  -- (6) Audit row inside the transaction. Both surfaces (item-
  -- candidate, deal-candidate) carry their respective IDs so a
  -- reviewer can reconstruct the full promotion shape.
  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'entity_admin',
    'approve_review_row',
    jsonb_build_object(
      'review_id', p_review_id,
      'reviewer_persona_id', p_reviewer_persona_id,
      'source_item_id', v_source_item_id,
      'candidate_deal_id', v_candidate_deal_id,
      'sponsorship_id', v_sponsorship_id,
      'final_brand_id', v_final_brand_id,
      'final_property_id', v_final_property_id,
      'overrode_brand', v_overrode_brand,
      'overrode_property', v_overrode_property,
      'surface',
        case
          when v_candidate_deal_id is not null then 'deal'
          else 'item'
        end
    ),
    '{}'::text[]
  );

  return v_sponsorship_id;
end;
$$;

revoke all on function admin_approve_review_row(
  uuid, uuid, uuid, text
) from public;
grant execute on function admin_approve_review_row(
  uuid, uuid, uuid, text
) to service_role, postgres;
