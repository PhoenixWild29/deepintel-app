-- Migration 0027 - Activation & Ambush Intelligence v1.
--
-- Adds review-gated activation signals for Brand x Property activity. These
-- rows intentionally do NOT overload sponsorship_activations; confirmed
-- contractual activation assets stay there, while this table captures sourced
-- sponsor and non-sponsor activation signals for admin review.

create extension if not exists "uuid-ossp";

create table if not exists activation_signals (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null references properties(id),
  brand_id uuid not null references brands(id),
  sponsorship_id uuid references sponsorships(id) on delete set null,
  is_ambush_candidate boolean generated always as (sponsorship_id is null) stored,
  asset_kind text not null,
  headline text not null,
  summary text not null,
  source_item_id uuid references items(id) on delete set null,
  source_url text not null,
  source_label text not null,
  source_accessed_at timestamptz not null,
  observed_at date,
  status text not null default 'review_pending',
  reviewed_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  confidence numeric(3, 2) not null default 0.50,
  classifier_used_llm boolean not null default false,
  correlation_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_deleted boolean not null default false
);

alter table activation_signals
  drop constraint if exists activation_signals_asset_kind_check;
alter table activation_signals
  add constraint activation_signals_asset_kind_check
  check (
    asset_kind in (
      'commercial_collateral',
      'in_store_promotion',
      'outdoor_advertising',
      'broadcast_spot',
      'digital_campaign',
      'athlete_ambassador',
      'event_presence',
      'other'
    )
  );

alter table activation_signals
  drop constraint if exists activation_signals_status_check;
alter table activation_signals
  add constraint activation_signals_status_check
  check (status in ('review_pending', 'confirmed', 'rejected', 'archived'));

alter table activation_signals
  drop constraint if exists activation_signals_lifecycle_check;
alter table activation_signals
  add constraint activation_signals_lifecycle_check
  check (
    (
      status = 'review_pending'
      and reviewed_by_persona_id is null
      and reviewed_at is null
    )
    or (
      status in ('confirmed', 'rejected', 'archived')
      and reviewed_by_persona_id is not null
      and reviewed_at is not null
    )
  );

alter table activation_signals
  drop constraint if exists activation_signals_source_required_check;
alter table activation_signals
  add constraint activation_signals_source_required_check
  check (
    length(trim(source_url)) > 0
    and length(trim(source_label)) > 0
    and source_accessed_at is not null
  );

alter table activation_signals
  drop constraint if exists activation_signals_text_checks;
alter table activation_signals
  add constraint activation_signals_text_checks
  check (
    length(trim(headline)) > 0
    and length(trim(summary)) > 0
    and char_length(summary) <= 500
    and length(trim(correlation_id)) > 0
  );

alter table activation_signals
  drop constraint if exists activation_signals_confidence_check;
alter table activation_signals
  add constraint activation_signals_confidence_check
  check (confidence >= 0 and confidence <= 1);

create index if not exists activation_signals_property_status_idx
  on activation_signals(property_id, status, updated_at desc)
  where is_deleted = false;

create index if not exists activation_signals_brand_status_idx
  on activation_signals(brand_id, status, updated_at desc)
  where is_deleted = false;

create index if not exists activation_signals_sponsorship_idx
  on activation_signals(sponsorship_id)
  where sponsorship_id is not null and is_deleted = false;

create index if not exists activation_signals_source_item_idx
  on activation_signals(source_item_id)
  where source_item_id is not null and is_deleted = false;

drop index if exists activation_signals_one_per_source_idx;
create unique index activation_signals_one_per_source_idx
  on activation_signals (
    property_id,
    brand_id,
    asset_kind,
    (coalesce(source_item_id::text, md5(source_url)))
  )
  where is_deleted = false;

create or replace function activation_signals_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists activation_signals_set_updated_at_trg on activation_signals;
create trigger activation_signals_set_updated_at_trg
  before update on activation_signals
  for each row
  execute function activation_signals_set_updated_at();

create or replace function activation_signals_validate_sponsorship()
returns trigger
language plpgsql
as $$
declare
  v_brand_id uuid;
  v_property_id uuid;
begin
  if new.sponsorship_id is null then
    return new;
  end if;

  select brand_id, property_id
  into v_brand_id, v_property_id
  from sponsorships
  where id = new.sponsorship_id
    and is_deleted = false;

  if not found then
    raise exception
      'activation_signals.sponsorship_id % is missing or soft-deleted',
      new.sponsorship_id
      using errcode = '23503';
  end if;

  if v_brand_id is distinct from new.brand_id
     or v_property_id is distinct from new.property_id then
    raise exception
      'activation_signals.sponsorship_id % does not match brand/property pair',
      new.sponsorship_id
      using errcode = '22023';
  end if;

  return new;
end;
$$;

drop trigger if exists activation_signals_validate_sponsorship_trg on activation_signals;
create trigger activation_signals_validate_sponsorship_trg
  before insert or update of sponsorship_id, brand_id, property_id on activation_signals
  for each row
  execute function activation_signals_validate_sponsorship();

alter table activation_signals enable row level security;
drop policy if exists activation_signals_service_role on activation_signals;
create policy activation_signals_service_role on activation_signals
  for all to service_role using (true) with check (true);
