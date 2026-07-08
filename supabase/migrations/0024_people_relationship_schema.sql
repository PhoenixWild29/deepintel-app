-- Migration 0024 - Order 6 P6-1 people relationship schema.
--
-- Adds the public people metadata extensions and the reviewed relationship
-- graph tables. Invariants, normalizers, and partial unique indexes land in
-- 0025 so this migration remains additive and easy to reason about.

create extension if not exists "uuid-ossp";

-- ============================================================================
-- account_people extensions. Existing rows are treated as canonical manual
-- imports; future machine-discovered rows should land in the review queue
-- until an admin promotes them.
-- ============================================================================
alter table account_people
  add column if not exists normalized_full_name text;

alter table account_people
  add column if not exists aliases text[];

alter table account_people
  add column if not exists current_title text;

alter table account_people
  add column if not exists department text;

alter table account_people
  add column if not exists seniority text;

alter table account_people
  add column if not exists public_city text;

alter table account_people
  add column if not exists public_region text;

alter table account_people
  add column if not exists profile_status text;

alter table account_people
  add column if not exists resolution_status text;

alter table account_people
  add column if not exists primary_source_url text;

alter table account_people
  add column if not exists primary_source_label text;

alter table account_people
  add column if not exists primary_source_accessed_at timestamptz;

alter table account_people
  add column if not exists last_verified_at timestamptz;

alter table account_people
  add column if not exists verified_by_persona_id text references profiles(user_id) on delete set null;

alter table account_people
  add column if not exists is_deleted boolean;

update account_people
set normalized_full_name = lower(regexp_replace(trim(full_name), '[[:space:]]+', ' ', 'g'))
where normalized_full_name is null;

update account_people
set aliases = '{}'
where aliases is null;

update account_people
set current_title = title
where current_title is null and title is not null;

update account_people
set profile_status = 'canonical'
where profile_status is null;

update account_people
set resolution_status = 'manual_imported'
where resolution_status is null;

update account_people
set is_deleted = false
where is_deleted is null;

alter table account_people
  alter column aliases set default '{}',
  alter column aliases set not null,
  alter column profile_status set default 'draft_candidate',
  alter column profile_status set not null,
  alter column resolution_status set default 'manual_imported',
  alter column resolution_status set not null,
  alter column is_deleted set default false,
  alter column is_deleted set not null;

create index if not exists account_people_normalized_name_idx
  on account_people(account_id, normalized_full_name)
  where is_deleted = false;

create index if not exists account_people_profile_status_idx
  on account_people(profile_status, updated_at desc)
  where is_deleted = false;

create index if not exists account_people_seniority_idx
  on account_people(seniority)
  where seniority is not null and is_deleted = false;

-- ============================================================================
-- relationships - canonical reviewed relationship graph.
-- ============================================================================
create table if not exists relationships (
  id uuid primary key default uuid_generate_v4(),
  relationship_kind text not null,
  subject_person_id uuid not null references account_people(id) on delete cascade,
  object_person_id uuid references account_people(id) on delete cascade,
  object_account_id uuid references accounts(id),
  object_brand_id uuid references brands(id),
  object_property_id uuid references properties(id),
  direction text not null default 'directed',
  status text not null default 'review_pending',
  resolution_status text not null default 'admin_curated',
  relationship_strength text not null default 'weak_public',
  start_date date,
  end_date date,
  is_current boolean,
  source_url text,
  source_label text,
  source_published_at timestamptz,
  source_accessed_at timestamptz,
  source_quote text,
  source_hash text,
  confidence numeric(3, 2),
  resolver_used_llm boolean not null default false,
  resolver_correlation_id text,
  created_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_deleted boolean not null default false
);

create index if not exists relationships_subject_idx
  on relationships(subject_person_id, status, updated_at desc)
  where is_deleted = false;

create index if not exists relationships_object_person_idx
  on relationships(object_person_id, status, updated_at desc)
  where object_person_id is not null and is_deleted = false;

create index if not exists relationships_object_account_idx
  on relationships(object_account_id, status, updated_at desc)
  where object_account_id is not null and is_deleted = false;

create index if not exists relationships_object_brand_idx
  on relationships(object_brand_id, status, updated_at desc)
  where object_brand_id is not null and is_deleted = false;

create index if not exists relationships_object_property_idx
  on relationships(object_property_id, status, updated_at desc)
  where object_property_id is not null and is_deleted = false;

create index if not exists relationships_source_hash_idx
  on relationships(source_hash)
  where source_hash is not null;

-- Optional multi-source provenance table. Each row is one public/admin-curated
-- source supporting an already-reviewed edge.
create table if not exists relationship_sources (
  id uuid primary key default uuid_generate_v4(),
  relationship_id uuid not null references relationships(id) on delete cascade,
  source_url text not null,
  source_label text not null,
  source_published_at timestamptz,
  source_accessed_at timestamptz not null,
  source_quote text,
  source_hash text not null,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists relationship_sources_unique_source_idx
  on relationship_sources(relationship_id, source_hash);

create index if not exists relationship_sources_relationship_idx
  on relationship_sources(relationship_id, created_at desc);

-- ============================================================================
-- relationship_review_queue - candidate people and edges awaiting review.
-- ============================================================================
create table if not exists relationship_review_queue (
  id uuid primary key default uuid_generate_v4(),

  -- Source context. At least one is required by 0025.
  source_item_id uuid references items(id) on delete set null,
  candidate_deal_id uuid references deals(id) on delete set null,
  candidate_brand_id uuid references brands(id) on delete set null,
  candidate_account_id uuid references accounts(id) on delete set null,
  manual_upload_id text,

  -- Candidate person fields.
  candidate_person_id uuid references account_people(id) on delete set null,
  candidate_full_name text,
  candidate_title text,
  candidate_account_person_account_id uuid references accounts(id) on delete set null,
  candidate_linkedin_url text,
  candidate_public_profile_url text,
  candidate_profile_claims jsonb not null default '{}'::jsonb,
  candidate_person_confidence numeric(3, 2),

  -- Candidate relationship fields.
  candidate_subject_person_id uuid references account_people(id) on delete set null,
  candidate_object_person_id uuid references account_people(id) on delete set null,
  candidate_object_account_id uuid references accounts(id) on delete set null,
  candidate_object_brand_id uuid references brands(id) on delete set null,
  candidate_object_property_id uuid references properties(id) on delete set null,
  candidate_relationship_kind text,
  candidate_evidence_snippet text,
  candidate_relationship_confidence numeric(3, 2),

  -- Source/provenance fields retained after PII purge.
  source_url text,
  source_label text,
  source_published_at timestamptz,
  source_accessed_at timestamptz,
  source_hash text,

  -- LLM resolver metadata.
  resolver_used_llm boolean not null default false,
  llm_rationale text,
  refusal_reason text,
  candidate_ids_considered jsonb not null default '[]'::jsonb,
  confidence_band text,
  resolver_correlation_id text not null,

  -- Review lifecycle.
  review_status text not null default 'pending',
  reviewed_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  rejected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists relationship_review_queue_status_idx
  on relationship_review_queue(review_status, created_at desc);

create index if not exists relationship_review_queue_source_item_idx
  on relationship_review_queue(source_item_id)
  where source_item_id is not null;

create index if not exists relationship_review_queue_deal_idx
  on relationship_review_queue(candidate_deal_id)
  where candidate_deal_id is not null;

create index if not exists relationship_review_queue_brand_idx
  on relationship_review_queue(candidate_brand_id)
  where candidate_brand_id is not null;

create index if not exists relationship_review_queue_account_idx
  on relationship_review_queue(candidate_account_id)
  where candidate_account_id is not null;

create index if not exists relationship_review_queue_correlation_idx
  on relationship_review_queue(resolver_correlation_id);

create index if not exists relationship_review_queue_source_hash_idx
  on relationship_review_queue(source_hash)
  where source_hash is not null;

-- ============================================================================
-- RLS posture from birth for new tables. account_people already has RLS and a
-- service-role policy from migration 0010.
-- ============================================================================
alter table relationships enable row level security;
drop policy if exists relationships_service_role on relationships;
create policy relationships_service_role on relationships
  for all to service_role using (true) with check (true);

alter table relationship_sources enable row level security;
drop policy if exists relationship_sources_service_role on relationship_sources;
create policy relationship_sources_service_role on relationship_sources
  for all to service_role using (true) with check (true);

alter table relationship_review_queue enable row level security;
drop policy if exists relationship_review_queue_service_role on relationship_review_queue;
create policy relationship_review_queue_service_role on relationship_review_queue
  for all to service_role using (true) with check (true);
