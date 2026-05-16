-- 0020_admin_approve_review_row.sql
-- Order 5 BP-3 admin curation RPC.
--
-- Atomic admin approval: locks the pending review row, finds-or-creates
-- the Sponsorship for the admin's chosen (or fallback) Brand × Property,
-- appends the source item, writes the audit_log row, and flips the
-- review row to 'approved' with reviewer stamps — all in one
-- transaction. Adjacent to BP-2's resolver_auto_link RPC; both share
-- the find-or-create-sponsorship logic.
--
-- Closes Codex BP-3 round-2 review:
--   blocker #1: SELECT FOR UPDATE now filters on review_status='pending'
--               so the lock predicate is load-bearing under any
--               isolation level. Concurrent double-approve race
--               cleanly: winner gets the row, loser sees no row,
--               raises 'not pending', rolls back.
--   blocker #2: cross-sponsorship attribution check. If the source
--               item is already attributed to a different non-deleted
--               sponsorship, refuse to add a second attribution.
--               Admin must reject this review or pick a Brand ×
--               Property matching the existing sponsorship.
--   important #1: overrode_* flags computed inside the RPC against
--                 the locked row's candidate fields. Accurate under
--                 race.
--   important #2: audit_log INSERT moved inside the RPC transaction.
--                 If the audit fails, the canonical change rolls back.
--                 Stronger than the previous fail-soft external
--                 audit insert.
--
-- Known limitation (Codex BP-3 round-2 important #3): the RPC finds-
-- or-creates a sponsorship for (brand, property) without admin-choice
-- of a specific target sponsorship_id. If multiple active sponsorships
-- exist for the same Brand × Property pair (e.g., different designations),
-- the RPC attaches to the newest active row. Admin can use BP-3
-- inline edit (future) or direct DB edit to re-route. For BP-3 v0.1
-- this is accepted; v0.2 may add a target-sponsorship-id override.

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
  v_candidate_brand_id uuid;
  v_candidate_property_id uuid;
  v_final_brand_id uuid;
  v_final_property_id uuid;
  v_sponsorship_id uuid;
  v_other_sponsorship_id uuid;
  v_overrode_brand boolean;
  v_overrode_property boolean;
begin
  -- (1) Lock the pending row. WHERE review_status='pending' makes the
  -- lock predicate load-bearing — if the row is no longer pending
  -- (e.g., a concurrent admin already approved or rejected), the
  -- query returns no rows and we raise. Codex round-2 blocker #1.
  select source_item_id, candidate_brand_id, candidate_property_id
  into v_source_item_id, v_candidate_brand_id, v_candidate_property_id
  from resolver_review_queue
  where id = p_review_id
    and review_status = 'pending'
  for update;

  if not found then
    raise exception
      'admin_approve_review_row: review row % is not pending or does not exist',
      p_review_id;
  end if;
  if v_source_item_id is null then
    raise exception
      'admin_approve_review_row: review row % has no source_item_id (orphaned)',
      p_review_id;
  end if;

  -- (2) Compute final brand/property under lock. Override wins;
  -- fallback to the row's candidate fields. Both must end non-null
  -- or we cannot approve. Codex round-2 important #1: computing
  -- overrode_* against the LOCKED row's candidate values means the
  -- audit flags are accurate even if another admin somehow raced
  -- between the API's body parsing and the RPC call.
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

  -- (3) Find-or-create sponsorship — same logic as resolver_auto_link.
  --     Designation-agnostic SELECT (round-2 BP-2 important #1). Active
  --     wins; otherwise newest created_at first.
  select id into v_sponsorship_id
  from sponsorships
  where brand_id = v_final_brand_id
    and property_id = v_final_property_id
    and is_deleted = false
    and status in ('active', 'rumored')
  order by case status when 'active' then 0 else 1 end, created_at desc
  limit 1;

  if v_sponsorship_id is not null then
    update sponsorships
    set source_item_ids = source_item_ids || v_source_item_id::uuid
    where id = v_sponsorship_id
      and not (v_source_item_id::uuid = any(source_item_ids));
  else
    insert into sponsorships (
      brand_id, property_id, designation, status, source_item_ids
    )
    values (
      v_final_brand_id, v_final_property_id, 'unspecified', 'rumored',
      array[v_source_item_id]::uuid[]
    )
    on conflict (brand_id, property_id, designation)
      where status = 'rumored' and is_deleted = false
      do nothing
    returning id into v_sponsorship_id;

    if v_sponsorship_id is null then
      select id into v_sponsorship_id
      from sponsorships
      where brand_id = v_final_brand_id
        and property_id = v_final_property_id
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
      v_final_brand_id, v_final_property_id;
  end if;

  -- (4) Cross-sponsorship attribution check. Codex round-2 blocker #2:
  --     if the source item is already attributed to a DIFFERENT non-
  --     deleted sponsorship, refuse to attach it here too. The array
  --     overlap operator `&&` uses the GIN index on source_item_ids
  --     (sponsorships_source_items_gin_idx from migration 0018).
  --
  -- Admin remedy: reject this review, OR re-approve with a Brand ×
  -- Property combination that matches the existing sponsorship.
  -- Direct sponsorship-edit UX for cross-sponsorship re-routing is a
  -- v0.2 follow-up.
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

  -- (6) Write audit_log INSIDE the transaction. Codex round-2
  --     important #2: stronger guarantee than the prior fail-soft
  --     external audit insert. If this fails, the entire RPC rolls
  --     back including the canonical sponsorship change.
  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'entity_admin',
    'approve_review_row',
    jsonb_build_object(
      'review_id', p_review_id,
      'reviewer_persona_id', p_reviewer_persona_id,
      'source_item_id', v_source_item_id,
      'sponsorship_id', v_sponsorship_id,
      'final_brand_id', v_final_brand_id,
      'final_property_id', v_final_property_id,
      'overrode_brand', v_overrode_brand,
      'overrode_property', v_overrode_property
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
