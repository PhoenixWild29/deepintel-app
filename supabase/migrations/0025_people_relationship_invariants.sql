-- Migration 0025 - Order 6 P6-1 people relationship invariants.
--
-- Tightens the additive schema from 0024 with DB-backed lifecycle rules,
-- source requirements, canonical uniqueness, and provenance guards.

-- ============================================================================
-- Normalization helpers.
-- ============================================================================
create or replace function order6_normalize_name(p_name text)
returns text
language sql
immutable
as $$
  select lower(regexp_replace(trim(coalesce(p_name, '')), '[[:space:]]+', ' ', 'g'))
$$;

create or replace function order6_normalize_text_array(p_values text[])
returns text[]
language sql
immutable
as $$
  select coalesce(
    (
      select array_agg(a order by lower(a), a)
      from (
        select distinct on (lower(a)) a
        from (
          select trim(t) as a
          from unnest(coalesce(p_values, '{}'::text[])) as t
        ) trimmed
        where length(a) > 0
        order by lower(a), a
      ) deduped
    ),
    '{}'::text[]
  )
$$;

create or replace function account_people_order6_normalize()
returns trigger
language plpgsql
as $$
begin
  new.normalized_full_name = order6_normalize_name(new.full_name);
  new.aliases = order6_normalize_text_array(new.aliases);
  if new.current_title is null then
    new.current_title = new.title;
  end if;
  return new;
end;
$$;

drop trigger if exists account_people_order6_normalize_trg on account_people;
create trigger account_people_order6_normalize_trg
  before insert or update on account_people
  for each row
  execute function account_people_order6_normalize();

update account_people
set
  normalized_full_name = order6_normalize_name(full_name),
  aliases = order6_normalize_text_array(aliases),
  current_title = coalesce(current_title, title)
where is_deleted = false;

alter table account_people
  alter column normalized_full_name set not null;

alter table account_people
  drop constraint if exists account_people_normalized_full_name_nonempty;
alter table account_people
  add constraint account_people_normalized_full_name_nonempty
  check (is_deleted = true or length(normalized_full_name) > 0);

alter table account_people
  drop constraint if exists account_people_department_check;
alter table account_people
  add constraint account_people_department_check
  check (
    department is null or department in (
      'marketing', 'partnerships', 'sponsorships', 'brand', 'media',
      'procurement', 'executive', 'agency', 'investor_relations', 'other'
    )
  );

alter table account_people
  drop constraint if exists account_people_seniority_check;
alter table account_people
  add constraint account_people_seniority_check
  check (
    seniority is null or seniority in (
      'c_suite', 'evp_svp', 'vp', 'director', 'manager',
      'advisor', 'board', 'contractor', 'other'
    )
  );

alter table account_people
  drop constraint if exists account_people_profile_status_check;
alter table account_people
  add constraint account_people_profile_status_check
  check (
    profile_status in (
      'draft_candidate', 'review_pending', 'canonical', 'rejected', 'archived'
    )
  );

alter table account_people
  drop constraint if exists account_people_resolution_status_check;
alter table account_people
  add constraint account_people_resolution_status_check
  check (
    resolution_status in (
      'admin_curated', 'auto_resolved_pending_review',
      'auto_resolved_approved', 'manual_imported', 'rejected'
    )
  );

-- Defensive cleanup before replacing the legacy full_name/title unique index.
-- Candidate duplicates are allowed, but canonical non-deleted normalized names
-- are not. Keep the earliest canonical row per account/name and soft-delete the
-- rest so the new partial unique index can build on upgraded environments.
update account_people ap
set is_deleted = true,
    updated_at = now()
from (
  select id,
    row_number() over (
      partition by account_id, normalized_full_name
      order by created_at, id
    ) as rn
  from account_people
  where profile_status = 'canonical' and is_deleted = false
) ranked
where ap.id = ranked.id and ranked.rn > 1;

drop index if exists account_people_unique_idx;
drop index if exists account_people_canonical_account_name_unique_idx;
create unique index account_people_canonical_account_name_unique_idx
  on account_people(account_id, normalized_full_name)
  where profile_status = 'canonical' and is_deleted = false;

-- ============================================================================
-- relationships constraints and canonical edge uniqueness.
-- ============================================================================
alter table relationships
  drop constraint if exists relationships_kind_check;
alter table relationships
  add constraint relationships_kind_check
  check (
    relationship_kind in (
      'worked_with', 'reports_to', 'former_colleague', 'board_overlap',
      'advisor_to', 'introduced_by', 'public_event_overlap',
      'current_employee', 'former_employee', 'board_member', 'advisor',
      'contractor', 'agency_of_record_contact', 'investor',
      'public_spokesperson', 'decision_maker_for'
    )
  );

alter table relationships
  drop constraint if exists relationships_direction_check;
alter table relationships
  add constraint relationships_direction_check
  check (direction in ('directed', 'undirected'));

alter table relationships
  drop constraint if exists relationships_status_check;
alter table relationships
  add constraint relationships_status_check
  check (status in ('review_pending', 'canonical', 'rejected', 'archived'));

alter table relationships
  drop constraint if exists relationships_resolution_status_check;
alter table relationships
  add constraint relationships_resolution_status_check
  check (
    resolution_status in (
      'admin_curated', 'auto_resolved_pending_review',
      'auto_resolved_approved', 'manual_imported', 'rejected'
    )
  );

alter table relationships
  drop constraint if exists relationships_strength_check;
alter table relationships
  add constraint relationships_strength_check
  check (relationship_strength in ('explicit', 'strong_public', 'weak_public'));

alter table relationships
  drop constraint if exists relationships_object_xor_check;
alter table relationships
  add constraint relationships_object_xor_check
  check (
    num_nonnulls(
      object_person_id,
      object_account_id,
      object_brand_id,
      object_property_id
    ) = 1
  );

alter table relationships
  drop constraint if exists relationships_no_self_edge_check;
alter table relationships
  add constraint relationships_no_self_edge_check
  check (object_person_id is null or subject_person_id <> object_person_id);

alter table relationships
  drop constraint if exists relationships_kind_object_class_check;
alter table relationships
  add constraint relationships_kind_object_class_check
  check (
    (
      object_person_id is not null
      and relationship_kind in (
        'worked_with', 'reports_to', 'former_colleague', 'board_overlap',
        'advisor_to', 'introduced_by', 'public_event_overlap'
      )
    )
    or (
      (object_account_id is not null or object_brand_id is not null or object_property_id is not null)
      and relationship_kind in (
        'current_employee', 'former_employee', 'board_member', 'advisor',
        'contractor', 'agency_of_record_contact', 'investor',
        'public_spokesperson', 'decision_maker_for'
      )
    )
  );

alter table relationships
  drop constraint if exists relationships_direction_kind_check;
alter table relationships
  add constraint relationships_direction_kind_check
  check (
    (
      relationship_kind in ('reports_to', 'advisor_to', 'introduced_by')
      and direction = 'directed'
    )
    or (
      relationship_kind in (
        'worked_with', 'former_colleague', 'board_overlap',
        'public_event_overlap'
      )
      and direction = 'undirected'
    )
    or (
      relationship_kind in (
        'current_employee', 'former_employee', 'board_member', 'advisor',
        'contractor', 'agency_of_record_contact', 'investor',
        'public_spokesperson', 'decision_maker_for'
      )
      and direction = 'directed'
    )
  );

alter table relationships
  drop constraint if exists relationships_confidence_check;
alter table relationships
  add constraint relationships_confidence_check
  check (confidence is null or (confidence >= 0 and confidence <= 1));

alter table relationships
  drop constraint if exists relationships_date_order_check;
alter table relationships
  add constraint relationships_date_order_check
  check (end_date is null or start_date is null or end_date >= start_date);

alter table relationships
  drop constraint if exists relationships_source_required_check;
alter table relationships
  add constraint relationships_source_required_check
  check (
    status = 'rejected'
    or (
      source_url is not null and length(trim(source_url)) > 0
      and source_label is not null and length(trim(source_label)) > 0
      and source_accessed_at is not null
      and source_hash is not null and length(trim(source_hash)) > 0
    )
  );

alter table relationships
  drop constraint if exists relationships_source_quote_length_check;
alter table relationships
  add constraint relationships_source_quote_length_check
  check (source_quote is null or char_length(source_quote) <= 300);

alter table relationships
  drop constraint if exists relationships_canonical_review_check;
alter table relationships
  add constraint relationships_canonical_review_check
  check (
    status <> 'canonical'
    or (reviewed_by_persona_id is not null and reviewed_at is not null)
  );

-- Defensive cleanup before canonical unique edge index creation.
update relationships r
set is_deleted = true,
    updated_at = now()
from (
  select id,
    row_number() over (
      partition by
        case
          when direction = 'undirected' and object_person_id is not null
            then least(subject_person_id::text, object_person_id::text)
          else subject_person_id::text
        end,
        case
          when direction = 'undirected' and object_person_id is not null
            then greatest(subject_person_id::text, object_person_id::text)
          when object_person_id is not null
            then 'person:' || object_person_id::text
          when object_account_id is not null
            then 'account:' || object_account_id::text
          when object_brand_id is not null
            then 'brand:' || object_brand_id::text
          else 'property:' || object_property_id::text
        end,
        relationship_kind,
        source_hash
      order by created_at, id
    ) as rn
  from relationships
  where status = 'canonical' and is_deleted = false
) ranked
where r.id = ranked.id and ranked.rn > 1;

drop index if exists relationships_unique_canonical_edge_idx;
create unique index relationships_unique_canonical_edge_idx
  on relationships (
    (
      case
        when direction = 'undirected' and object_person_id is not null
          then least(subject_person_id::text, object_person_id::text)
        else subject_person_id::text
      end
    ),
    (
      case
        when direction = 'undirected' and object_person_id is not null
          then greatest(subject_person_id::text, object_person_id::text)
        when object_person_id is not null
          then 'person:' || object_person_id::text
        when object_account_id is not null
          then 'account:' || object_account_id::text
        when object_brand_id is not null
          then 'brand:' || object_brand_id::text
        else 'property:' || object_property_id::text
      end
    ),
    relationship_kind,
    source_hash
  )
  where status = 'canonical' and is_deleted = false;

-- ============================================================================
-- relationship_sources provenance constraints.
-- ============================================================================
alter table relationship_sources
  drop constraint if exists relationship_sources_source_nonempty_check;
alter table relationship_sources
  add constraint relationship_sources_source_nonempty_check
  check (
    length(trim(source_url)) > 0
    and length(trim(source_label)) > 0
    and length(trim(source_hash)) > 0
  );

alter table relationship_sources
  drop constraint if exists relationship_sources_quote_length_check;
alter table relationship_sources
  add constraint relationship_sources_quote_length_check
  check (source_quote is null or char_length(source_quote) <= 300);

create or replace function relationship_sources_append_only_guard()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'relationship_sources rows are append-only; add a new source row instead';
  end if;

  if tg_op = 'DELETE' and pg_trigger_depth() <= 1 then
    raise exception 'relationship_sources rows are append-only; delete the parent relationship for hard-delete cleanup';
  end if;

  return old;
end;
$$;

drop trigger if exists relationship_sources_append_only_update_trg on relationship_sources;
create trigger relationship_sources_append_only_update_trg
  before update on relationship_sources
  for each row
  execute function relationship_sources_append_only_guard();

drop trigger if exists relationship_sources_append_only_delete_trg on relationship_sources;
create trigger relationship_sources_append_only_delete_trg
  before delete on relationship_sources
  for each row
  execute function relationship_sources_append_only_guard();

-- ============================================================================
-- relationship_review_queue constraints.
-- ============================================================================
alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_status_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_status_check
  check (
    review_status in (
      'pending', 'approved', 'rejected',
      'needs_more_evidence', 'auto_linked_audit_only'
    )
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_confidence_band_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_confidence_band_check
  check (
    confidence_band is null
    or confidence_band in ('high', 'medium', 'low', 'refuse')
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_person_confidence_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_person_confidence_check
  check (
    candidate_person_confidence is null
    or (candidate_person_confidence >= 0 and candidate_person_confidence <= 1)
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_relationship_confidence_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_relationship_confidence_check
  check (
    candidate_relationship_confidence is null
    or (
      candidate_relationship_confidence >= 0
      and candidate_relationship_confidence <= 1
    )
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_kind_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_kind_check
  check (
    candidate_relationship_kind is null
    or candidate_relationship_kind in (
      'worked_with', 'reports_to', 'former_colleague', 'board_overlap',
      'advisor_to', 'introduced_by', 'public_event_overlap',
      'current_employee', 'former_employee', 'board_member', 'advisor',
      'contractor', 'agency_of_record_contact', 'investor',
      'public_spokesperson', 'decision_maker_for'
    )
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_candidate_object_xor_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_candidate_object_xor_check
  check (
    num_nonnulls(
      candidate_object_person_id,
      candidate_object_account_id,
      candidate_object_brand_id,
      candidate_object_property_id
    ) <= 1
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_has_source_context_check;
-- Source-context FKs in 0024 are ON DELETE SET NULL so review history can
-- survive parent cleanup. This check intentionally blocks deleting the sole
-- source-context row while a queue row still depends on it; admins must reject
-- or otherwise resolve the queue row first.
alter table relationship_review_queue
  add constraint relationship_review_queue_has_source_context_check
  check (
    source_item_id is not null
    or candidate_deal_id is not null
    or candidate_brand_id is not null
    or candidate_account_id is not null
    or (manual_upload_id is not null and length(trim(manual_upload_id)) > 0)
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_source_required_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_source_required_check
  check (
    review_status = 'rejected'
    or (
      source_url is not null and length(trim(source_url)) > 0
      and source_label is not null and length(trim(source_label)) > 0
      and source_accessed_at is not null
      and source_hash is not null and length(trim(source_hash)) > 0
    )
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_evidence_length_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_evidence_length_check
  check (
    candidate_evidence_snippet is null
    or char_length(candidate_evidence_snippet) <= 300
  );

alter table relationship_review_queue
  drop constraint if exists relationship_review_queue_lifecycle_check;
alter table relationship_review_queue
  add constraint relationship_review_queue_lifecycle_check
  check (
    (
      review_status in ('pending', 'auto_linked_audit_only')
      and reviewed_by_persona_id is null
      and reviewed_at is null
      and rejected_at is null
    )
    or (
      review_status in ('approved', 'needs_more_evidence')
      and reviewed_by_persona_id is not null
      and reviewed_at is not null
      and rejected_at is null
    )
    or (
      review_status = 'rejected'
      and reviewed_by_persona_id is not null
      and reviewed_at is not null
      and rejected_at is not null
    )
  );

-- ============================================================================
-- updated_at triggers and soft-delete guards.
-- ============================================================================
create or replace function order6_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function order6_soft_deleted_row_guard()
returns trigger
language plpgsql
as $$
begin
  if old.is_deleted = true then
    raise exception '% row % is soft-deleted and cannot be mutated', tg_table_name, old.id;
  end if;

  return new;
end;
$$;

drop trigger if exists account_people_soft_deleted_row_guard_trg on account_people;
create trigger account_people_soft_deleted_row_guard_trg
  before update on account_people
  for each row
  when (old.is_deleted = true)
  execute function order6_soft_deleted_row_guard();

drop trigger if exists relationships_soft_deleted_row_guard_trg on relationships;
create trigger relationships_soft_deleted_row_guard_trg
  before update on relationships
  for each row
  when (old.is_deleted = true)
  execute function order6_soft_deleted_row_guard();

drop trigger if exists account_people_set_updated_at_trg on account_people;
create trigger account_people_set_updated_at_trg
  before update on account_people
  for each row
  execute function order6_set_updated_at();

drop trigger if exists relationships_set_updated_at_trg on relationships;
create trigger relationships_set_updated_at_trg
  before update on relationships
  for each row
  execute function order6_set_updated_at();

drop trigger if exists relationship_review_queue_set_updated_at_trg on relationship_review_queue;
create trigger relationship_review_queue_set_updated_at_trg
  before update on relationship_review_queue
  for each row
  execute function order6_set_updated_at();
