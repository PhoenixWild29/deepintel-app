-- 0029_prospect_universe_and_venue_reference.sql
-- Workstream F: tiered account-universe overlay and reviewed SportsBiz venue/event list.

create table if not exists target_account_universe (
  account_id uuid primary key references accounts(id) on delete cascade,
  universe_tier smallint not null,
  active boolean not null default true,
  rationale text not null,
  updated_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint target_account_universe_tier_check check (universe_tier between 1 and 3)
);

-- Preserve the established anchor priority and give every already-seeded graph
-- account an explicit, admin-editable tier. This is a DeepIntel reference seed,
-- not a hot-lead score.
insert into target_account_universe (account_id, universe_tier, rationale)
select
  id,
  case
    when is_anchor then 1
    when industry in ('Sports Tech', 'Gaming / Tech', 'Apparel') then 2
    else 3
  end,
  'DeepIntel account-graph reference seed; not a buy-signal score'
from accounts
on conflict (account_id) do nothing;

create index if not exists target_account_universe_rank_idx
  on target_account_universe(active, universe_tier, updated_at desc);

create table if not exists sportsbiz_venue_reference (
  id uuid primary key default uuid_generate_v4(),
  property_id uuid not null unique references properties(id) on delete cascade,
  display_name text not null,
  active boolean not null default true,
  review_status text not null default 'pending',
  source_label text not null,
  source_date date not null,
  notes text,
  created_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_by_persona_id text references profiles(user_id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sportsbiz_venue_reference_status_check
    check (review_status in ('pending', 'confirmed', 'rejected')),
  constraint sportsbiz_venue_reference_review_check
    check (
      (review_status = 'pending' and reviewed_by_persona_id is null and reviewed_at is null)
      or (review_status in ('confirmed', 'rejected') and reviewed_at is not null)
    )
);

-- A real event already present in the seeded Sarah/Wells Fargo account context.
-- No sponsorship row is invented here; opportunities still require reviewed
-- active sponsorship facts already present in the entity graph.
insert into properties (canonical_name, aliases, property_kind, sport_category, geography, notes)
select
  'Wells Fargo Championship',
  array['Wells Fargo Championship'],
  'event',
  'golf',
  'US',
  'Workstream F reference seed derived from the existing account-manager watchlist'
where not exists (
  select 1 from properties where lower(canonical_name) = lower('Wells Fargo Championship') and is_deleted = false
);

insert into sportsbiz_venue_reference (
  property_id, display_name, active, review_status, source_label, source_date, notes, reviewed_at
)
select
  id,
  canonical_name,
  true,
  'confirmed',
  'DeepIntel seeded Wells Fargo account context',
  '2026-07-11'::date,
  'Admin-editable Workstream F seed; venue/event scope only',
  now()
from properties
where lower(canonical_name) = lower('Wells Fargo Championship') and is_deleted = false
on conflict (property_id) do nothing;

create index if not exists sportsbiz_venue_reference_active_idx
  on sportsbiz_venue_reference(active, review_status, display_name);

alter table target_account_universe enable row level security;
drop policy if exists target_account_universe_service_role on target_account_universe;
create policy target_account_universe_service_role on target_account_universe
  for all to service_role using (true) with check (true);

alter table sportsbiz_venue_reference enable row level security;
drop policy if exists sportsbiz_venue_reference_service_role on sportsbiz_venue_reference;
create policy sportsbiz_venue_reference_service_role on sportsbiz_venue_reference
  for all to service_role using (true) with check (true);
