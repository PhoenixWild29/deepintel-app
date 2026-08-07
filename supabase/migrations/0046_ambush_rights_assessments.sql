-- 0046_ambush_rights_assessments.sql
-- Append-only rights-axis proposals for Ambush Radar. The existing
-- ambush_signals.grade remains the independent confusion axis.

create extension if not exists pgcrypto;

create table if not exists ambush_rights_assessments (
  id uuid primary key default gen_random_uuid(),
  ambush_signal_id uuid not null references ambush_signals(id) on delete restrict,
  is_ambush_candidate boolean not null,
  proposed_strength text,
  conflicting_sponsorship_id uuid references sponsorships(id) on delete restrict,
  conflict_category text,
  reasoning text not null,
  review_status text not null default 'review_pending',
  reviewed_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  supersedes_assessment_id uuid references ambush_rights_assessments(id) on delete restrict,
  basis_fingerprint text not null,
  correlation_id text not null,
  created_at timestamptz not null default now(),
  is_deleted boolean not null default false,
  constraint ambush_rights_candidate_strength_check check (
    (is_ambush_candidate = false and proposed_strength is null)
    or (is_ambush_candidate = true and proposed_strength is not null)
  ),
  constraint ambush_rights_strength_check check (
    proposed_strength is null or proposed_strength in ('weak', 'strong', 'strongest')
  ),
  constraint ambush_rights_conflict_category_check check (
    conflict_category is null or conflict_category in (
      'financial_services', 'beverages', 'automotive', 'tech',
      'consumer_goods', 'telecom', 'retail', 'healthcare', 'pharma',
      'airlines', 'hotels', 'insurance', 'food', 'apparel', 'gaming',
      'media', 'energy', 'crypto', 'other', 'payments', 'banking',
      'credit_card', 'wireless_carrier', 'beer', 'soft_drink',
      'energy_drink', 'qsr'
    )
  ),
  constraint ambush_rights_conflict_pair_check check (
    (conflicting_sponsorship_id is null and conflict_category is null)
    or (conflicting_sponsorship_id is not null and conflict_category is not null)
  ),
  constraint ambush_rights_strong_conflict_check check (
    proposed_strength not in ('strong', 'strongest')
    or (conflicting_sponsorship_id is not null and conflict_category is not null)
  ),
  constraint ambush_rights_review_status_check check (
    review_status in ('review_pending', 'confirmed', 'rejected')
  ),
  constraint ambush_rights_review_lifecycle_check check (
    (review_status = 'review_pending' and reviewed_by_persona_id is null and reviewed_at is null)
    or (review_status in ('confirmed', 'rejected') and reviewed_by_persona_id is not null and reviewed_at is not null)
  ),
  constraint ambush_rights_text_check check (
    length(trim(reasoning)) > 0
    and length(trim(basis_fingerprint)) > 0
    and length(trim(correlation_id)) > 0
  ),
  constraint ambush_rights_not_self_superseding_check check (
    supersedes_assessment_id is null or supersedes_assessment_id <> id
  )
);

create index if not exists ambush_rights_assessments_signal_idx
  on ambush_rights_assessments (ambush_signal_id, created_at desc)
  where is_deleted = false;

create index if not exists ambush_rights_assessments_review_idx
  on ambush_rights_assessments (review_status, created_at desc)
  where is_deleted = false;

create unique index if not exists ambush_rights_assessments_basis_uidx
  on ambush_rights_assessments (ambush_signal_id, basis_fingerprint)
  where is_deleted = false;

alter table ambush_rights_assessments enable row level security;
revoke all on table ambush_rights_assessments from public, anon, authenticated;
grant select, insert on table ambush_rights_assessments to service_role;
grant update (review_status, reviewed_by_persona_id, reviewed_at, is_deleted)
  on table ambush_rights_assessments to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'ambush_rights_assessments'
      and policyname = 'ambush_rights_assessments_service_role'
  ) then
    create policy ambush_rights_assessments_service_role
      on ambush_rights_assessments
      for all to service_role using (true) with check (true);
  end if;
end;
$$;
