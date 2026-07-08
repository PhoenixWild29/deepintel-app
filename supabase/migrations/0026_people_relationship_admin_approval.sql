-- Migration 0026 - Order 6 P6-3 people relationship admin approval.
--
-- Transactional RPCs for the admin-only People / Relationship review surface.
-- These functions are the only P6-3 path that promotes queued candidates into
-- canonical account_people or relationships rows.

create or replace function order6_relationship_direction(p_kind text)
returns text
language sql
immutable
as $$
  select case
    when p_kind in (
      'worked_with', 'former_colleague', 'board_overlap', 'public_event_overlap'
    ) then 'undirected'
    else 'directed'
  end
$$;

create or replace function order6_relationship_strength(p_confidence numeric)
returns text
language sql
immutable
as $$
  select case
    when coalesce(p_confidence, 0) >= 0.85 then 'explicit'
    when coalesce(p_confidence, 0) >= 0.70 then 'strong_public'
    else 'weak_public'
  end
$$;

create or replace function admin_approve_relationship_review_row(
  p_queue_id uuid,
  p_reviewer_persona_id text,
  p_action text,
  p_override_person_id uuid default null,
  p_override_account_id uuid default null,
  p_override_full_name text default null,
  p_override_title text default null,
  p_override_public_profile_url text default null,
  p_override_relationship_kind text default null,
  p_override_subject_person_id uuid default null,
  p_override_object_person_id uuid default null,
  p_override_object_account_id uuid default null,
  p_override_object_brand_id uuid default null,
  p_override_object_property_id uuid default null
)
returns jsonb
language plpgsql
as $$
declare
  v_row relationship_review_queue%rowtype;
  v_person_id uuid;
  v_relationship_id uuid;
  v_person_account_id uuid;
  v_person_name text;
  v_person_title text;
  v_public_profile_url text;
  v_subject_person_id uuid;
  v_object_person_id uuid;
  v_object_account_id uuid;
  v_object_brand_id uuid;
  v_object_property_id uuid;
  v_kind text;
  v_direction text;
  v_target_count integer;
  v_confidence numeric;
  v_person_requested boolean;
  v_edge_requested boolean;
  v_subject_profile_status text;
  v_object_profile_status text;
  v_person_rows_changed integer;
  v_overrode_person boolean;
  v_overrode_account boolean;
  v_overrode_edge boolean;
begin
  if p_action not in ('approve_person', 'approve_edge', 'approve_both') then
    raise exception 'admin_approve_relationship_review_row: invalid action %', p_action
      using errcode = '22023';
  end if;

  v_person_requested := p_action in ('approve_person', 'approve_both');
  v_edge_requested := p_action in ('approve_edge', 'approve_both');

  select *
  into v_row
  from relationship_review_queue
  where id = p_queue_id
    and review_status = 'pending'
  for update;

  if not found then
    raise exception
      'admin_approve_relationship_review_row: queue row % is not pending or does not exist',
      p_queue_id
      using errcode = 'P0002';
  end if;

  if v_row.source_url is null
     or length(trim(v_row.source_url)) = 0
     or v_row.source_label is null
     or length(trim(v_row.source_label)) = 0
     or v_row.source_accessed_at is null
     or v_row.source_hash is null
     or length(trim(v_row.source_hash)) = 0 then
    raise exception
      'admin_approve_relationship_review_row: queue row % lacks required source evidence',
      p_queue_id
      using errcode = '22023';
  end if;

  v_overrode_person :=
    (
      p_override_person_id is not null
      and p_override_person_id is distinct from v_row.candidate_person_id
    )
    or (
      p_override_full_name is not null
      and p_override_full_name is distinct from v_row.candidate_full_name
    )
    or (
      p_override_title is not null
      and p_override_title is distinct from v_row.candidate_title
    )
    or (
      p_override_public_profile_url is not null
      and p_override_public_profile_url is distinct from coalesce(
        v_row.candidate_public_profile_url,
        v_row.candidate_linkedin_url
      )
    );
  v_overrode_account :=
    p_override_account_id is not null
    and p_override_account_id is distinct from coalesce(
      v_row.candidate_account_person_account_id,
      v_row.candidate_account_id,
      v_row.candidate_object_account_id
    );
  v_overrode_edge :=
    (
      p_override_relationship_kind is not null
      and p_override_relationship_kind is distinct from v_row.candidate_relationship_kind
    )
    or (
      p_override_subject_person_id is not null
      and p_override_subject_person_id is distinct from v_row.candidate_subject_person_id
    )
    or (
      p_override_object_person_id is not null
      and p_override_object_person_id is distinct from v_row.candidate_object_person_id
    )
    or (
      p_override_object_account_id is not null
      and p_override_object_account_id is distinct from v_row.candidate_object_account_id
    )
    or (
      p_override_object_brand_id is not null
      and p_override_object_brand_id is distinct from v_row.candidate_object_brand_id
    )
    or (
      p_override_object_property_id is not null
      and p_override_object_property_id is distinct from v_row.candidate_object_property_id
    );

  if p_override_person_id is not null then
    perform 1
    from account_people
    where id = p_override_person_id and is_deleted = false
    for share;
    if not found then
      raise exception
        'admin_approve_relationship_review_row: person % is missing or soft-deleted',
        p_override_person_id
        using errcode = '23503';
    end if;
  end if;

  if v_person_requested then
    v_person_id := coalesce(p_override_person_id, v_row.candidate_person_id);
    v_person_account_id := coalesce(
      p_override_account_id,
      v_row.candidate_account_person_account_id,
      v_row.candidate_account_id,
      v_row.candidate_object_account_id
    );
    v_person_name := nullif(trim(coalesce(p_override_full_name, v_row.candidate_full_name)), '');
    v_person_title := nullif(trim(coalesce(p_override_title, v_row.candidate_title)), '');
    v_public_profile_url := nullif(trim(coalesce(
      p_override_public_profile_url,
      v_row.candidate_public_profile_url,
      v_row.candidate_linkedin_url
    )), '');

    if v_person_id is null then
      if v_person_account_id is null then
        raise exception
          'admin_approve_relationship_review_row: approve_person requires account_id'
          using errcode = '22023';
      end if;
      if v_person_name is null then
        raise exception
          'admin_approve_relationship_review_row: approve_person requires full_name'
          using errcode = '22023';
      end if;

      perform 1 from accounts where id = v_person_account_id for share;
      if not found then
        raise exception
          'admin_approve_relationship_review_row: account % is missing',
          v_person_account_id
          using errcode = '23503';
      end if;

      begin
        insert into account_people (
          account_id,
          full_name,
          title,
          current_title,
          linkedin_url,
          source_url,
          source_confidence,
          pii_level,
          profile_status,
          resolution_status,
          primary_source_url,
          primary_source_label,
          primary_source_accessed_at,
          last_verified_at,
          verified_by_persona_id,
          is_deleted
        )
        values (
          v_person_account_id,
          v_person_name,
          v_person_title,
          v_person_title,
          v_public_profile_url,
          v_row.source_url,
          coalesce(v_row.candidate_person_confidence, 0.70),
          'public_profile_only',
          'canonical',
          'auto_resolved_approved',
          v_row.source_url,
          v_row.source_label,
          v_row.source_accessed_at,
          now(),
          p_reviewer_persona_id,
          false
        )
        returning id into v_person_id;
      exception
        when unique_violation then
          raise exception
            'a canonical person with this name already exists in this account - approve with p_override_person_id to update them instead'
            using errcode = '23505';
      end;
    else
      v_person_rows_changed := 0;
      begin
        update account_people
        set
          full_name = coalesce(v_person_name, full_name),
          title = coalesce(v_person_title, title),
          current_title = coalesce(v_person_title, current_title, title),
          linkedin_url = coalesce(v_public_profile_url, linkedin_url),
          source_url = coalesce(v_row.source_url, source_url),
          source_confidence = coalesce(v_row.candidate_person_confidence, source_confidence),
          profile_status = 'canonical',
          resolution_status = 'auto_resolved_approved',
          primary_source_url = v_row.source_url,
          primary_source_label = v_row.source_label,
          primary_source_accessed_at = v_row.source_accessed_at,
          last_verified_at = now(),
          verified_by_persona_id = p_reviewer_persona_id
        where id = v_person_id
          and is_deleted = false;
        get diagnostics v_person_rows_changed = row_count;
      exception
        when unique_violation then
          raise exception
            'a canonical person with this name already exists in this account - approve with p_override_person_id to update them instead'
            using errcode = '23505';
      end;

      if v_person_rows_changed = 0 then
        raise exception
          'admin_approve_relationship_review_row: person % is missing or soft-deleted',
          v_person_id
          using errcode = '23503';
      end if;
    end if;
  else
    v_person_id := coalesce(p_override_person_id, v_row.candidate_person_id);
  end if;

  if v_edge_requested then
    v_kind := coalesce(p_override_relationship_kind, v_row.candidate_relationship_kind);
    if v_kind is null then
      raise exception
        'admin_approve_relationship_review_row: approve_edge requires relationship_kind'
        using errcode = '22023';
    end if;
    if v_kind not in (
      'worked_with', 'reports_to', 'former_colleague', 'board_overlap',
      'advisor_to', 'introduced_by', 'public_event_overlap',
      'current_employee', 'former_employee', 'board_member', 'advisor',
      'contractor', 'agency_of_record_contact', 'investor',
      'public_spokesperson', 'decision_maker_for'
    ) then
      raise exception
        'admin_approve_relationship_review_row: unsupported relationship_kind %',
        v_kind
        using errcode = '22023';
    end if;

    v_subject_person_id := coalesce(
      p_override_subject_person_id,
      v_row.candidate_subject_person_id,
      v_person_id,
      v_row.candidate_person_id
    );
    if v_subject_person_id is null then
      raise exception
        'admin_approve_relationship_review_row: approve_edge requires subject_person_id'
        using errcode = '22023';
    end if;

    select profile_status
    into v_subject_profile_status
    from account_people
    where id = v_subject_person_id and is_deleted = false
    for share;
    if not found then
      raise exception
        'admin_approve_relationship_review_row: subject person % is missing or soft-deleted',
        v_subject_person_id
        using errcode = '23503';
    end if;
    if v_subject_profile_status is distinct from 'canonical' then
      raise exception
        'subject person % is not canonical; use approve_both or approve the person first',
        v_subject_person_id
        using errcode = '22023';
    end if;

    v_object_person_id := coalesce(p_override_object_person_id, v_row.candidate_object_person_id);
    v_object_account_id := coalesce(p_override_object_account_id, v_row.candidate_object_account_id);
    v_object_brand_id := coalesce(p_override_object_brand_id, v_row.candidate_object_brand_id);
    v_object_property_id := coalesce(p_override_object_property_id, v_row.candidate_object_property_id);
    v_target_count := num_nonnulls(
      v_object_person_id,
      v_object_account_id,
      v_object_brand_id,
      v_object_property_id
    );
    if v_target_count <> 1 then
      raise exception
        'admin_approve_relationship_review_row: approve_edge requires exactly one object target'
        using errcode = '22023';
    end if;

    if v_object_person_id is not null then
      if v_subject_person_id = v_object_person_id then
        raise exception
          'admin_approve_relationship_review_row: subject_person_id cannot equal object_person_id'
          using errcode = '22023';
      end if;
      if v_kind not in (
        'worked_with', 'reports_to', 'former_colleague', 'board_overlap',
        'advisor_to', 'introduced_by', 'public_event_overlap'
      ) then
        raise exception
          'admin_approve_relationship_review_row: relationship_kind % requires a company/property target',
          v_kind
          using errcode = '22023';
      end if;
      select profile_status
      into v_object_profile_status
      from account_people
      where id = v_object_person_id and is_deleted = false
      for share;
      if not found then
        raise exception
          'admin_approve_relationship_review_row: object person % is missing or soft-deleted',
          v_object_person_id
          using errcode = '23503';
      end if;
      if v_object_profile_status is distinct from 'canonical' then
        raise exception
          'object person % is not canonical; approve the person first',
          v_object_person_id
          using errcode = '22023';
      end if;
    else
      if v_kind in (
        'worked_with', 'reports_to', 'former_colleague', 'board_overlap',
        'advisor_to', 'introduced_by', 'public_event_overlap'
      ) then
        raise exception
          'admin_approve_relationship_review_row: relationship_kind % requires a person target',
          v_kind
          using errcode = '22023';
      end if;
      if v_object_account_id is not null then
        perform 1 from accounts where id = v_object_account_id for share;
        if not found then
          raise exception
            'admin_approve_relationship_review_row: account % is missing',
            v_object_account_id
            using errcode = '23503';
        end if;
      end if;
      if v_object_brand_id is not null then
        perform 1 from brands where id = v_object_brand_id and is_deleted = false for share;
        if not found then
          raise exception
            'admin_approve_relationship_review_row: brand % is missing or soft-deleted',
            v_object_brand_id
            using errcode = '23503';
        end if;
      end if;
      if v_object_property_id is not null then
        perform 1 from properties where id = v_object_property_id and is_deleted = false for share;
        if not found then
          raise exception
            'admin_approve_relationship_review_row: property % is missing or soft-deleted',
            v_object_property_id
            using errcode = '23503';
        end if;
      end if;
    end if;

    v_direction := order6_relationship_direction(v_kind);
    v_confidence := coalesce(
      v_row.candidate_relationship_confidence,
      v_row.candidate_person_confidence,
      0.70
    );

    begin
      insert into relationships (
        relationship_kind,
        subject_person_id,
        object_person_id,
        object_account_id,
        object_brand_id,
        object_property_id,
        direction,
        status,
        resolution_status,
        relationship_strength,
        source_url,
        source_label,
        source_published_at,
        source_accessed_at,
        source_quote,
        source_hash,
        confidence,
        resolver_used_llm,
        resolver_correlation_id,
        created_by_persona_id,
        reviewed_by_persona_id,
        reviewed_at,
        is_deleted
      )
      values (
        v_kind,
        v_subject_person_id,
        v_object_person_id,
        v_object_account_id,
        v_object_brand_id,
        v_object_property_id,
        v_direction,
        'canonical',
        'auto_resolved_approved',
        order6_relationship_strength(v_confidence),
        v_row.source_url,
        v_row.source_label,
        v_row.source_published_at,
        v_row.source_accessed_at,
        v_row.candidate_evidence_snippet,
        v_row.source_hash,
        v_confidence,
        v_row.resolver_used_llm,
        v_row.resolver_correlation_id,
        p_reviewer_persona_id,
        p_reviewer_persona_id,
        now(),
        false
      )
      returning id into v_relationship_id;
    exception
      when unique_violation then
        raise exception
          'a canonical relationship for this subject, target, kind, and source already exists - reject or resolve the queued row instead'
          using errcode = '23505';
    end;
  end if;

  update relationship_review_queue
  set
    candidate_person_id = coalesce(v_person_id, candidate_person_id),
    candidate_subject_person_id = case
      when v_edge_requested then v_subject_person_id
      else candidate_subject_person_id
    end,
    candidate_object_person_id = case
      when v_edge_requested then v_object_person_id
      else candidate_object_person_id
    end,
    candidate_object_account_id = case
      when v_edge_requested then v_object_account_id
      else candidate_object_account_id
    end,
    candidate_object_brand_id = case
      when v_edge_requested then v_object_brand_id
      else candidate_object_brand_id
    end,
    candidate_object_property_id = case
      when v_edge_requested then v_object_property_id
      else candidate_object_property_id
    end,
    candidate_relationship_kind = coalesce(v_kind, candidate_relationship_kind),
    review_status = 'approved',
    reviewed_by_persona_id = p_reviewer_persona_id,
    reviewed_at = now(),
    rejected_at = null
  where id = p_queue_id;

  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'people_admin',
    'approve_relationship_review_row',
    jsonb_build_object(
      'queue_id', p_queue_id,
      'reviewer_persona_id', p_reviewer_persona_id,
      'action', p_action,
      'person_id', v_person_id,
      'relationship_id', v_relationship_id,
      'relationship_kind', v_kind,
      'overrode_person', v_overrode_person,
      'overrode_account', v_overrode_account,
      'overrode_edge', v_overrode_edge
    ),
    '{}'::text[]
  );

  return jsonb_build_object(
    'person_id', v_person_id,
    'relationship_id', v_relationship_id,
    'action', p_action
  );
end;
$$;

revoke all on function admin_approve_relationship_review_row(
  uuid, text, text, uuid, uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid
) from public;
grant execute on function admin_approve_relationship_review_row(
  uuid, text, text, uuid, uuid, text, text, text, text, uuid, uuid, uuid, uuid, uuid
) to service_role, postgres;

create or replace function admin_reject_relationship_review_row(
  p_queue_id uuid,
  p_reviewer_persona_id text,
  p_reason text default null
)
returns boolean
language plpgsql
as $$
declare
  v_row relationship_review_queue%rowtype;
begin
  select *
  into v_row
  from relationship_review_queue
  where id = p_queue_id
    and review_status = 'pending'
  for update;

  if not found then
    return false;
  end if;

  update relationship_review_queue
  set
    review_status = 'rejected',
    reviewed_by_persona_id = p_reviewer_persona_id,
    reviewed_at = now(),
    rejected_at = now(),
    refusal_reason = coalesce(nullif(trim(p_reason), ''), refusal_reason)
  where id = p_queue_id;

  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'people_admin',
    'reject_relationship_review_row',
    jsonb_build_object(
      'queue_id', p_queue_id,
      'reviewer_persona_id', p_reviewer_persona_id,
      'reason', p_reason,
      'source_item_id', v_row.source_item_id,
      'source_hash', v_row.source_hash
    ),
    '{}'::text[]
  );

  return true;
end;
$$;

revoke all on function admin_reject_relationship_review_row(uuid, text, text) from public;
grant execute on function admin_reject_relationship_review_row(uuid, text, text)
  to service_role, postgres;

create or replace function admin_relationship_review_needs_more_evidence(
  p_queue_id uuid,
  p_reviewer_persona_id text,
  p_reason text default null
)
returns boolean
language plpgsql
as $$
declare
  v_row relationship_review_queue%rowtype;
begin
  select *
  into v_row
  from relationship_review_queue
  where id = p_queue_id
    and review_status = 'pending'
  for update;

  if not found then
    return false;
  end if;

  update relationship_review_queue
  set
    review_status = 'needs_more_evidence',
    reviewed_by_persona_id = p_reviewer_persona_id,
    reviewed_at = now(),
    rejected_at = null,
    refusal_reason = coalesce(nullif(trim(p_reason), ''), refusal_reason)
  where id = p_queue_id;

  insert into audit_log (agent_id, tool, args, security_flags)
  values (
    'people_admin',
    'relationship_review_needs_more_evidence',
    jsonb_build_object(
      'queue_id', p_queue_id,
      'reviewer_persona_id', p_reviewer_persona_id,
      'reason', p_reason,
      'source_item_id', v_row.source_item_id,
      'source_hash', v_row.source_hash
    ),
    '{}'::text[]
  );

  return true;
end;
$$;

revoke all on function admin_relationship_review_needs_more_evidence(uuid, text, text) from public;
grant execute on function admin_relationship_review_needs_more_evidence(uuid, text, text)
  to service_role, postgres;
