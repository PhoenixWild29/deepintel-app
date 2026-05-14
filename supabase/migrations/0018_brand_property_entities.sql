-- 0018_brand_property_entities.sql
-- Order 5 of the Strategic Revenue Engine — Brand and Property Entity Layer.
--
-- Promotes sponsorship from a stream of items into a structured relational
-- domain model. Five new tables:
--
--   brands                   — the company that pays for sponsorship inventory
--   properties               — the sponsorable asset (league, team, venue, ...)
--   sponsorships             — a Brand-Property relationship with designation,
--                              category, term, fees, status, source items
--   sponsorship_activations  — per-asset rows under a Sponsorship (TV spot, in-
--                              venue signage, digital campaign, etc.)
--   resolver_review_queue    — admin review surface for the §2.4 resolver agent's
--                              candidate matches before they promote to canonical
--
-- BP-1 ships schema + indexes + RLS + lifecycle constraints only. The §2.4
-- resolver agent (BP-2), admin curation UI (BP-3), public detail views (BP-4),
-- Revenue Engine entity-aware integration (BP-5), and one-time backfill (BP-6)
-- land in subsequent PRs.
--
-- Locked enums from Spec_Order_5 §2.1, §2.2, §2.3:
--
--   Brand vertical (controlled vocab; spec gives examples, this is the canonical
--                   set — financial_services / beverages / automotive / tech /
--                   consumer_goods + a usable rest-of-economy spread).
--
--   Property kind:    league, team, venue, event, athlete, media_property,
--                     tour, conference, league_subproperty.
--   Property sport:   nfl, nba, mlb, nhl, mls, ncaa, golf, tennis, racing,
--                     esports, boxing, mma, soccer, olympics, multi_sport, other.
--
--   Sponsorship designation (LOCKED §2.3):
--     title_sponsor, presenting_sponsor, official_partner, official_supplier,
--     proud_partner, powered_by, in_association_with, media_partner,
--     founding_partner, marketing_partner, unspecified.
--
--   Sponsorship category (LOCKED §2.3):
--     naming_rights, jersey_patch, entitlement, category_exclusivity,
--     presenting_partnership, supplier, media, activation_only.
--
--   Sponsorship status (LOCKED §2.3):
--     active, expired, terminated_early, announced_not_started, rumored,
--     negotiating.
--
--   Activation asset kind (LOCKED §2.3):
--     tv_spot, print_ad, digital_campaign, in_venue_signage, merchandise,
--     event_activation, social_post, pr_campaign, other.
--
--   Resolver review status:
--     pending, approved, rejected, auto_linked.
--
-- Content rules baked in at the DB layer (Spec_Order_5 §3):
--
--   - Brand / Property / Sponsorship are admin-curated; no programmatic
--     creation of canonical rows. The resolver writes candidates to
--     resolver_review_queue; admin approval promotes them. Schema permits
--     direct service-role inserts to support the admin promote flow.
--   - Soft-delete only. is_deleted boolean on brands, properties, sponsorships.
--     No on-delete-cascade from items / deals into entity tables.
--   - Rights fees are sourced or null. CHECK constraint enforces value_source
--     populated when annual_value is non-null.
--   - Activation assets are real or absent. CHECK constraint requires at
--     least one of asset_url or asset_file_ref.
--   - sponsorships.source_item_ids is append-only — DB trigger prevents
--     removal of existing ids on UPDATE.

create extension if not exists "uuid-ossp";

-- ============================================================================
-- brands — the company that pays for sponsorship inventory
-- ============================================================================
create table if not exists brands (
  id uuid primary key default uuid_generate_v4(),
  canonical_name text not null,
  aliases text[] default '{}',
  parent_brand_id uuid references brands(id) on delete set null,
  vertical text,
  country text,
  region text,
  aor_name text,
  aor_contact text,
  aor_last_updated timestamptz,
  public_website text,
  notes text,
  account_id uuid references accounts(id) on delete set null,
  is_deleted boolean not null default false,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table brands
  drop constraint if exists brands_canonical_name_nonempty;
alter table brands
  add constraint brands_canonical_name_nonempty
  check (length(trim(canonical_name)) > 0);

alter table brands
  drop constraint if exists brands_vertical_check;
alter table brands
  add constraint brands_vertical_check
  check (
    vertical is null or vertical in (
      'financial_services', 'beverages', 'automotive', 'tech',
      'consumer_goods', 'telecom', 'retail', 'healthcare', 'pharma',
      'airlines', 'hotels', 'insurance', 'food', 'apparel', 'gaming',
      'media', 'energy', 'crypto', 'other'
    )
  );

create index if not exists brands_canonical_name_idx
  on brands(lower(canonical_name))
  where is_deleted = false;

create index if not exists brands_vertical_idx
  on brands(vertical)
  where is_deleted = false;

create index if not exists brands_account_id_idx
  on brands(account_id)
  where account_id is not null and is_deleted = false;

create index if not exists brands_aliases_gin_idx
  on brands using gin(aliases);

-- ============================================================================
-- properties — the sponsorable asset (league, team, venue, event, ...)
-- ============================================================================
create table if not exists properties (
  id uuid primary key default uuid_generate_v4(),
  canonical_name text not null,
  aliases text[] default '{}',
  parent_property_id uuid references properties(id) on delete set null,
  property_kind text not null,
  sport_category text,
  geography text,
  public_website text,
  notes text,
  is_deleted boolean not null default false,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table properties
  drop constraint if exists properties_canonical_name_nonempty;
alter table properties
  add constraint properties_canonical_name_nonempty
  check (length(trim(canonical_name)) > 0);

alter table properties
  drop constraint if exists properties_property_kind_check;
alter table properties
  add constraint properties_property_kind_check
  check (
    property_kind in (
      'league', 'team', 'venue', 'event', 'athlete',
      'media_property', 'tour', 'conference', 'league_subproperty'
    )
  );

alter table properties
  drop constraint if exists properties_sport_category_check;
alter table properties
  add constraint properties_sport_category_check
  check (
    sport_category is null or sport_category in (
      'nfl', 'nba', 'mlb', 'nhl', 'mls', 'ncaa', 'golf', 'tennis',
      'racing', 'esports', 'boxing', 'mma', 'soccer', 'olympics',
      'multi_sport', 'other'
    )
  );

create index if not exists properties_canonical_name_idx
  on properties(lower(canonical_name))
  where is_deleted = false;

create index if not exists properties_kind_idx
  on properties(property_kind)
  where is_deleted = false;

create index if not exists properties_sport_idx
  on properties(sport_category)
  where is_deleted = false and sport_category is not null;

create index if not exists properties_aliases_gin_idx
  on properties using gin(aliases);

-- ============================================================================
-- sponsorships — the load-bearing entity: Brand × Property relationship
-- ============================================================================
create table if not exists sponsorships (
  id uuid primary key default uuid_generate_v4(),
  brand_id uuid not null references brands(id),
  property_id uuid not null references properties(id),
  designation text not null,
  designation_text text,
  sponsorship_category text,
  start_date date,
  end_date date,
  renewal_target_date date,
  annual_value numeric(15, 2),
  currency text default 'USD',
  value_source_item_id uuid references items(id) on delete set null,
  value_source_corpus_id uuid references knowledge_items(id) on delete set null,
  status text not null default 'rumored',
  source_item_ids uuid[] not null default '{}',
  deal_id uuid references deals(id) on delete set null,
  is_deleted boolean not null default false,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table sponsorships
  drop constraint if exists sponsorships_designation_check;
alter table sponsorships
  add constraint sponsorships_designation_check
  check (
    designation in (
      'title_sponsor', 'presenting_sponsor', 'official_partner',
      'official_supplier', 'proud_partner', 'powered_by',
      'in_association_with', 'media_partner', 'founding_partner',
      'marketing_partner', 'unspecified'
    )
  );

alter table sponsorships
  drop constraint if exists sponsorships_category_check;
alter table sponsorships
  add constraint sponsorships_category_check
  check (
    sponsorship_category is null or sponsorship_category in (
      'naming_rights', 'jersey_patch', 'entitlement',
      'category_exclusivity', 'presenting_partnership',
      'supplier', 'media', 'activation_only'
    )
  );

alter table sponsorships
  drop constraint if exists sponsorships_status_check;
alter table sponsorships
  add constraint sponsorships_status_check
  check (
    status in (
      'active', 'expired', 'terminated_early',
      'announced_not_started', 'rumored', 'negotiating'
    )
  );

-- Term bounds: end_date is on or after start_date when both present.
alter table sponsorships
  drop constraint if exists sponsorships_term_bounds_check;
alter table sponsorships
  add constraint sponsorships_term_bounds_check
  check (end_date is null or start_date is null or end_date >= start_date);

-- Spec §3 content rule: annual_value non-null requires a value source.
alter table sponsorships
  drop constraint if exists sponsorships_value_source_required_check;
alter table sponsorships
  add constraint sponsorships_value_source_required_check
  check (
    annual_value is null
    or value_source_item_id is not null
    or value_source_corpus_id is not null
  );

create index if not exists sponsorships_brand_idx
  on sponsorships(brand_id)
  where is_deleted = false;

create index if not exists sponsorships_property_idx
  on sponsorships(property_id)
  where is_deleted = false;

create index if not exists sponsorships_status_idx
  on sponsorships(status, end_date)
  where is_deleted = false;

create index if not exists sponsorships_deal_idx
  on sponsorships(deal_id)
  where deal_id is not null and is_deleted = false;

create index if not exists sponsorships_source_items_gin_idx
  on sponsorships using gin(source_item_ids);

-- A given Brand × Property pair can have multiple Sponsorship rows over time
-- (renewals, new designations under the same parties), but at most ONE
-- active row at any moment. Partial unique index enforces this.
create unique index if not exists sponsorships_one_active_per_pair
  on sponsorships(brand_id, property_id)
  where status = 'active' and is_deleted = false;

-- Spec §2.3 + §3 append-only contract on source_item_ids. New items can be
-- added when a renewal / extension / termination signal lands; existing ids
-- can never be removed. The DB enforces it so an admin mistake or a buggy
-- backfill path can't silently lose provenance.
create or replace function sponsorships_source_items_append_only()
returns trigger
language plpgsql
as $$
declare
  old_id uuid;
begin
  if old.source_item_ids is null then
    return new;
  end if;
  foreach old_id in array old.source_item_ids loop
    if not (old_id = any(coalesce(new.source_item_ids, '{}'::uuid[]))) then
      raise exception
        'sponsorships.source_item_ids is append-only: id % was removed (row=%)',
        old_id, old.id;
    end if;
  end loop;
  return new;
end;
$$;

drop trigger if exists sponsorships_source_items_append_only_trg on sponsorships;
create trigger sponsorships_source_items_append_only_trg
  before update on sponsorships
  for each row
  execute function sponsorships_source_items_append_only();

-- ============================================================================
-- sponsorship_activations — per-asset rows under a Sponsorship
-- ============================================================================
create table if not exists sponsorship_activations (
  id uuid primary key default uuid_generate_v4(),
  sponsorship_id uuid not null references sponsorships(id) on delete cascade,
  asset_kind text not null,
  asset_url text,
  asset_file_ref text,
  published_at timestamptz,
  notes text,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz default now()
);

alter table sponsorship_activations
  drop constraint if exists sponsorship_activations_kind_check;
alter table sponsorship_activations
  add constraint sponsorship_activations_kind_check
  check (
    asset_kind in (
      'tv_spot', 'print_ad', 'digital_campaign', 'in_venue_signage',
      'merchandise', 'event_activation', 'social_post', 'pr_campaign',
      'other'
    )
  );

-- Spec §3 content rule: an activation asset is real or absent. At least one
-- of asset_url or asset_file_ref must be populated.
alter table sponsorship_activations
  drop constraint if exists sponsorship_activations_asset_reference_check;
alter table sponsorship_activations
  add constraint sponsorship_activations_asset_reference_check
  check (asset_url is not null or asset_file_ref is not null);

create index if not exists sponsorship_activations_sponsorship_idx
  on sponsorship_activations(sponsorship_id, published_at desc);

create index if not exists sponsorship_activations_kind_idx
  on sponsorship_activations(asset_kind, published_at desc);

-- ============================================================================
-- resolver_review_queue — candidate matches the §2.4 resolver wrote, awaiting
-- admin approval before they promote to canonical brand/property/sponsorship
-- rows
-- ============================================================================
create table if not exists resolver_review_queue (
  id uuid primary key default uuid_generate_v4(),
  source_item_id uuid not null references items(id) on delete cascade,
  candidate_brand_id uuid references brands(id) on delete set null,
  candidate_property_id uuid references properties(id) on delete set null,
  candidate_sponsorship_id uuid references sponsorships(id) on delete set null,
  candidate_new_brand_name text,
  candidate_new_property_name text,
  brand_match_confidence numeric(3, 2),
  property_match_confidence numeric(3, 2),
  resolver_used_llm boolean not null default false,
  llm_rationale_brand text,
  llm_rationale_property text,
  is_sponsorship_event boolean,
  review_status text not null default 'pending',
  reviewed_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  resolver_correlation_id text not null,
  created_at timestamptz default now()
);

alter table resolver_review_queue
  drop constraint if exists resolver_review_queue_status_check;
alter table resolver_review_queue
  add constraint resolver_review_queue_status_check
  check (
    review_status in ('pending', 'approved', 'rejected', 'auto_linked')
  );

alter table resolver_review_queue
  drop constraint if exists resolver_review_queue_brand_confidence_check;
alter table resolver_review_queue
  add constraint resolver_review_queue_brand_confidence_check
  check (
    brand_match_confidence is null
    or (brand_match_confidence >= 0 and brand_match_confidence <= 1)
  );

alter table resolver_review_queue
  drop constraint if exists resolver_review_queue_property_confidence_check;
alter table resolver_review_queue
  add constraint resolver_review_queue_property_confidence_check
  check (
    property_match_confidence is null
    or (property_match_confidence >= 0 and property_match_confidence <= 1)
  );

-- Reviewed rows must have a reviewer + timestamp; pending rows must NOT.
-- 'auto_linked' is the high-confidence direct-link path (no human review
-- needed, but the row still lands here for audit visibility) — reviewer
-- fields stay null in that case.
alter table resolver_review_queue
  drop constraint if exists resolver_review_queue_lifecycle_check;
alter table resolver_review_queue
  add constraint resolver_review_queue_lifecycle_check
  check (
    (review_status in ('pending', 'auto_linked')
       and reviewed_by_persona_id is null
       and reviewed_at is null)
    or (review_status in ('approved', 'rejected')
       and reviewed_by_persona_id is not null
       and reviewed_at is not null)
  );

create index if not exists resolver_review_queue_status_idx
  on resolver_review_queue(review_status, created_at desc);

create index if not exists resolver_review_queue_source_item_idx
  on resolver_review_queue(source_item_id);

create index if not exists resolver_review_queue_correlation_idx
  on resolver_review_queue(resolver_correlation_id);

-- ============================================================================
-- updated_at autoset trigger for brands / properties / sponsorships
-- ============================================================================
create or replace function set_updated_at_now()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists brands_set_updated_at_trg on brands;
create trigger brands_set_updated_at_trg
  before update on brands
  for each row
  execute function set_updated_at_now();

drop trigger if exists properties_set_updated_at_trg on properties;
create trigger properties_set_updated_at_trg
  before update on properties
  for each row
  execute function set_updated_at_now();

drop trigger if exists sponsorships_set_updated_at_trg on sponsorships;
create trigger sponsorships_set_updated_at_trg
  before update on sponsorships
  for each row
  execute function set_updated_at_now();

-- ============================================================================
-- B4a RLS posture: service-role-only. Read + write goes through server
-- routes that re-enforce admin role on top.
-- ============================================================================
alter table brands enable row level security;
drop policy if exists brands_service_role on brands;
create policy brands_service_role on brands
  for all to service_role using (true) with check (true);

alter table properties enable row level security;
drop policy if exists properties_service_role on properties;
create policy properties_service_role on properties
  for all to service_role using (true) with check (true);

alter table sponsorships enable row level security;
drop policy if exists sponsorships_service_role on sponsorships;
create policy sponsorships_service_role on sponsorships
  for all to service_role using (true) with check (true);

alter table sponsorship_activations enable row level security;
drop policy if exists sponsorship_activations_service_role on sponsorship_activations;
create policy sponsorship_activations_service_role on sponsorship_activations
  for all to service_role using (true) with check (true);

alter table resolver_review_queue enable row level security;
drop policy if exists resolver_review_queue_service_role on resolver_review_queue;
create policy resolver_review_queue_service_role on resolver_review_queue
  for all to service_role using (true) with check (true);
