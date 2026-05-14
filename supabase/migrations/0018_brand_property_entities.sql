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
--   - sponsorships.source_item_ids is append-only AND duplicate-free —
--     DB trigger prevents removal of existing ids on UPDATE and rejects
--     duplicate ids on any operation.
--   - Empty / whitespace / duplicate aliases on brands and properties are
--     normalized away by a BEFORE INSERT OR UPDATE trigger. Callers can
--     ship messy alias arrays; the canonical form on disk is always
--     trimmed, non-empty, exact-case-deduplicated.
--   - Rights fees are non-negative when present; currency is ISO 4217
--     (three uppercase letters) when present; currency is required when
--     annual_value is set.
--   - Activation asset references are present AND non-empty.
--   - Brand and Property canonical_name are UNIQUE (case-insensitive) for
--     non-deleted rows — duplicate canonical entries are rejected. Defensive
--     soft-delete cleanup runs before the unique index is created so
--     installs that applied earlier iterations don't fail.
--   - Sponsorship value-source FK columns are ON DELETE RESTRICT — deleting
--     an item or knowledge_items row that a sponsorship cites as its value
--     source is blocked. Admin must explicitly null the value source (and
--     annual_value) on the sponsorship before deleting the source row.
--     This is the "deletion is rare and gated" posture from §3 applied in
--     both directions: entity deletion never cascades to source items, and
--     source deletion never silently degrades an entity's rights-fee claim.
--   - created_at / updated_at on all five new tables are NOT NULL (defaults
--     to now() on insert; protected by NOT NULL against explicit-null writes).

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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Codex round-2 nit #2: enforce NOT NULL on timestamp columns to match
-- the TypeScript types (which model them as always-present strings).
alter table brands alter column created_at set not null;
alter table brands alter column updated_at set not null;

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

-- Canonical name is unique (case-insensitive) for non-deleted brands.
-- Codex round-2 important #3: canonical implies uniqueness. The unique
-- index also doubles as the lookup index BP-2 / BP-3 will use.
--
-- Codex round-3 important #3 — defensive cleanup. Installs that applied
-- earlier iterations of this migration may have non-deleted duplicates
-- across case-insensitive canonical_name groups. Soft-delete all but the
-- earliest-created row in each group BEFORE creating the unique index, so
-- the index can build on already-applied environments. Fresh installs
-- no-op (the table is empty).
update brands b
set is_deleted = true,
    updated_at = now()
from (
  select id,
    row_number() over (
      partition by lower(canonical_name)
      order by created_at, id
    ) as rn
  from brands
  where is_deleted = false
) ranked
where b.id = ranked.id and ranked.rn > 1;

drop index if exists brands_canonical_name_idx;
create unique index if not exists brands_canonical_name_unique_idx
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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table properties alter column created_at set not null;
alter table properties alter column updated_at set not null;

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

-- Canonical name is unique (case-insensitive) for non-deleted properties.
-- Codex round-2 important #4: same canonical-entity contract as brands.
-- Codex round-3 important #3: defensive cleanup before the unique index.
update properties p
set is_deleted = true,
    updated_at = now()
from (
  select id,
    row_number() over (
      partition by lower(canonical_name)
      order by created_at, id
    ) as rn
  from properties
  where is_deleted = false
) ranked
where p.id = ranked.id and ranked.rn > 1;

drop index if exists properties_canonical_name_idx;
create unique index if not exists properties_canonical_name_unique_idx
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
  -- value_source FKs are ON DELETE RESTRICT (Codex round-3 important #1/#2):
  -- deleting an item / knowledge_items row that a sponsorship cites as its
  -- value source is blocked. Admin must explicitly null the value source
  -- on the sponsorship first. The prior SET NULL + cascade-trigger pattern
  -- was too permissive — an admin update that happened to null both
  -- value_source columns silently erased the rights-fee claim instead of
  -- being rejected by the value-source-required CHECK.
  value_source_item_id uuid references items(id) on delete restrict,
  value_source_corpus_id uuid references knowledge_items(id) on delete restrict,
  status text not null default 'rumored',
  source_item_ids uuid[] not null default '{}',
  deal_id uuid references deals(id) on delete set null,
  is_deleted boolean not null default false,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table sponsorships alter column created_at set not null;
alter table sponsorships alter column updated_at set not null;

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
-- See also sponsorships_value_source_cascade trigger below — when the
-- backing item or corpus row is deleted (FK ON DELETE SET NULL), the
-- trigger nulls annual_value too, so this CHECK still holds without
-- blocking the cascade. Codex round-2 important #1.
alter table sponsorships
  drop constraint if exists sponsorships_value_source_required_check;
alter table sponsorships
  add constraint sponsorships_value_source_required_check
  check (
    annual_value is null
    or value_source_item_id is not null
    or value_source_corpus_id is not null
  );

-- Rights fees are non-negative when present (Codex round-1 important #2).
-- A 0 value is allowed because in-kind / barter sponsorships legitimately
-- have $0 disclosed cash value; negative values never make sense.
alter table sponsorships
  drop constraint if exists sponsorships_annual_value_nonneg_check;
alter table sponsorships
  add constraint sponsorships_annual_value_nonneg_check
  check (annual_value is null or annual_value >= 0);

-- Currency is ISO 4217 (three uppercase letters) when present, and is
-- required when annual_value is non-null. The 'USD' default kicks in
-- on INSERT only — explicit nulls are allowed when annual_value is also
-- null. Codex round-1 important #3.
alter table sponsorships
  drop constraint if exists sponsorships_currency_format_check;
alter table sponsorships
  add constraint sponsorships_currency_format_check
  check (currency is null or currency ~ '^[A-Z]{3}$');

alter table sponsorships
  drop constraint if exists sponsorships_currency_required_when_value_check;
alter table sponsorships
  add constraint sponsorships_currency_required_when_value_check
  check (annual_value is null or currency is not null);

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

-- At most ONE active sponsorship per Brand × Property × Designation triple
-- (Codex round-1 important #4). The prior version unique'd on (brand_id,
-- property_id) only, which would have forbidden legitimate concurrent
-- relationships like "Wells Fargo = title_sponsor + official_supplier of
-- PGA TOUR". Including designation in the key permits distinct rights to
-- coexist while still blocking duplicate active rows of the same designation.
-- The marketing string `designation_text` is intentionally NOT in the key;
-- two designation_text variants for the same enum should still collide.
--
-- Codex round-2 important #2: the round-1 index name was
-- sponsorships_one_active_per_pair. Drop it explicitly so installs that
-- applied the earlier iteration of this migration don't keep the over-
-- strict pair-level unique index alongside the new per-designation one.
drop index if exists sponsorships_one_active_per_pair;
create unique index if not exists sponsorships_one_active_per_designation
  on sponsorships(brand_id, property_id, designation)
  where status = 'active' and is_deleted = false;

-- Spec §2.3 + §3 invariants on source_item_ids:
--   (a) duplicate-free — same id may not appear twice in the array (any op)
--   (b) append-only on UPDATE — existing ids cannot be removed
-- The DB enforces both so an admin mistake or a buggy backfill path can't
-- silently lose provenance or distort provenance counts. Codex round-1
-- important #5: duplicate-uuid case was previously unguarded.
create or replace function sponsorships_source_items_invariants()
returns trigger
language plpgsql
as $$
declare
  old_id uuid;
  unique_count int;
  total_count int;
begin
  -- (a) Reject duplicate ids within source_item_ids on any operation.
  total_count := coalesce(cardinality(new.source_item_ids), 0);
  if total_count > 0 then
    select count(distinct id) into unique_count
    from unnest(new.source_item_ids) as id;
    if unique_count <> total_count then
      raise exception
        'sponsorships.source_item_ids contains duplicate ids (row=%)',
        new.id;
    end if;
  end if;

  -- (b) Append-only on UPDATE: existing ids cannot be removed.
  if TG_OP = 'UPDATE' and old.source_item_ids is not null then
    foreach old_id in array old.source_item_ids loop
      if not (old_id = any(coalesce(new.source_item_ids, '{}'::uuid[]))) then
        raise exception
          'sponsorships.source_item_ids is append-only: id % was removed (row=%)',
          old_id, old.id;
      end if;
    end loop;
  end if;

  return new;
end;
$$;

-- Drop the legacy trigger name from the round-1 implementation, then create
-- the merged invariants trigger covering both INSERT and UPDATE.
drop trigger if exists sponsorships_source_items_append_only_trg on sponsorships;
drop trigger if exists sponsorships_source_items_invariants_trg on sponsorships;
create trigger sponsorships_source_items_invariants_trg
  before insert or update on sponsorships
  for each row
  execute function sponsorships_source_items_invariants();

-- Codex round-3 important #1/#2 + nit: the round-2 sponsorships_value_source_
-- cascade trigger fired on ANY update that nulled both value-source columns,
-- not just FK cascades. An admin UPDATE that accidentally cleared the source
-- columns would silently null annual_value (and currency) instead of being
-- rejected by the value-source-required CHECK. The trigger could not
-- distinguish admin updates from cascade updates at the row level, and
-- prompt-time detection via pg_trigger_depth() or similar is fragile.
--
-- Replaced with ON DELETE RESTRICT on the FK columns (declared inline in
-- the create table above, plus the alter-constraint statements below for
-- idempotency on installs that previously applied round-2). Source-row
-- deletion is now blocked when a sponsorship references the source; admin
-- must null the value-source columns and annual_value explicitly first.
-- This is the "deletion is rare and gated" posture from §3.
drop trigger if exists sponsorships_value_source_cascade_trg on sponsorships;
drop function if exists sponsorships_value_source_cascade();

-- Idempotently restate the FK posture for installs that applied round-2
-- with ON DELETE SET NULL. Postgres assigns the default
-- <table>_<column>_fkey name to the FKs declared inline above.
alter table sponsorships
  drop constraint if exists sponsorships_value_source_item_id_fkey;
alter table sponsorships
  add constraint sponsorships_value_source_item_id_fkey
  foreign key (value_source_item_id)
  references items(id)
  on delete restrict;

alter table sponsorships
  drop constraint if exists sponsorships_value_source_corpus_id_fkey;
alter table sponsorships
  add constraint sponsorships_value_source_corpus_id_fkey
  foreign key (value_source_corpus_id)
  references knowledge_items(id)
  on delete restrict;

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
  created_at timestamptz not null default now()
);

alter table sponsorship_activations alter column created_at set not null;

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
-- of asset_url or asset_file_ref must be populated AND non-empty.
-- Codex round-1 important #1: prior version allowed asset_url = '' to satisfy
-- the constraint while carrying no usable reference.
alter table sponsorship_activations
  drop constraint if exists sponsorship_activations_asset_reference_check;
alter table sponsorship_activations
  add constraint sponsorship_activations_asset_reference_check
  check (
    (asset_url is not null and length(trim(asset_url)) > 0)
    or (asset_file_ref is not null and length(trim(asset_file_ref)) > 0)
  );

create index if not exists sponsorship_activations_sponsorship_idx
  on sponsorship_activations(sponsorship_id, published_at desc);

create index if not exists sponsorship_activations_kind_idx
  on sponsorship_activations(asset_kind, published_at desc);

-- ============================================================================
-- resolver_review_queue — candidate matches the §2.4 resolver wrote, awaiting
-- admin approval before they promote to canonical brand/property/sponsorship
-- rows
-- ============================================================================
-- Note on FK posture: source_item_id is nullable + on delete set null so
-- forensic content (candidate IDs, confidence floats, LLM rationale,
-- correlation id) survives if the source item is later cleaned up. The
-- queue is an audit surface; Codex round-1 important #6 flagged the prior
-- on-delete-cascade as inconsistent with the spec's "source rows survive /
-- no cascade into entity tables" posture.
create table if not exists resolver_review_queue (
  id uuid primary key default uuid_generate_v4(),
  source_item_id uuid references items(id) on delete set null,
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
  created_at timestamptz not null default now()
);

alter table resolver_review_queue alter column created_at set not null;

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
-- Alias normalization for brands + properties.
--   Codex round-1 important #7: trim whitespace, drop empty entries,
--     deduplicate (was exact-case only).
--   Codex round-2 important #5: dedupe is now case-INSENSITIVE — "Wells
--     Fargo", "wells fargo", "WELLS FARGO" collapse to a single canonical
--     entry.
--   Codex round-2 nit #1: output array ordering is deterministic via
--     a trailing ORDER BY (case-insensitive lex) so audit diffs don't
--     churn on benign reorders.
--   Codex round-3 important #4: per-case-group winner now prefers "Title
--     Case" variants (initial-uppercase + has-lowercase) over ALL-CAPS or
--     all-lowercase. Heuristic: rank initial-uppercase first, then has-
--     lowercase, then lex order as final tiebreaker. For input {"Wells
--     Fargo", "wells fargo", "WELLS FARGO"}, the winner is "Wells Fargo".
--
-- Aliases are primarily for case-insensitive matching by the BP-2 resolver.
-- User-facing entity display should use canonical_name; admin curation in
-- BP-3 can edit aliases directly when a specific display variant is wanted.
-- ============================================================================
create or replace function order5_normalize_aliases(p_aliases text[])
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
          from unnest(coalesce(p_aliases, '{}'::text[])) as t
        ) as trimmed
        where length(a) > 0
        order by
          lower(a),
          -- prefer variants that begin with an uppercase letter
          case when a ~ '^[A-Z]' then 0 else 1 end,
          -- among those, prefer variants that have at least one lowercase
          -- letter (rejects pure ALL-CAPS)
          case when a ~ '[a-z]' then 0 else 1 end,
          -- deterministic final tiebreaker
          a
      ) as deduped
    ),
    '{}'::text[]
  )
$$;

create or replace function brands_normalize_aliases()
returns trigger
language plpgsql
as $$
begin
  new.aliases = order5_normalize_aliases(new.aliases);
  return new;
end;
$$;

drop trigger if exists brands_normalize_aliases_trg on brands;
create trigger brands_normalize_aliases_trg
  before insert or update on brands
  for each row
  execute function brands_normalize_aliases();

create or replace function properties_normalize_aliases()
returns trigger
language plpgsql
as $$
begin
  new.aliases = order5_normalize_aliases(new.aliases);
  return new;
end;
$$;

drop trigger if exists properties_normalize_aliases_trg on properties;
create trigger properties_normalize_aliases_trg
  before insert or update on properties
  for each row
  execute function properties_normalize_aliases();

-- ============================================================================
-- updated_at autoset trigger for brands / properties / sponsorships.
-- Codex round-1 nit #2: function name namespaced to order5_ so future
-- migrations defining their own touch-updated-at helpers don't collide.
-- ============================================================================
create or replace function order5_set_updated_at()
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
  execute function order5_set_updated_at();

drop trigger if exists properties_set_updated_at_trg on properties;
create trigger properties_set_updated_at_trg
  before update on properties
  for each row
  execute function order5_set_updated_at();

drop trigger if exists sponsorships_set_updated_at_trg on sponsorships;
create trigger sponsorships_set_updated_at_trg
  before update on sponsorships
  for each row
  execute function order5_set_updated_at();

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
