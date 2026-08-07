-- 0045_rights_exclusivity_schema.sql
-- Rights and exclusivity layer, schema only. No existing row is backfilled or
-- regraded. The current ambush_signals.grade remains the independent
-- confusion/timing/corroboration axis.

create extension if not exists pgcrypto;

create table if not exists rights_holders (
  id uuid primary key default gen_random_uuid(),
  canonical_name text not null,
  aliases text[] default '{}'::text[],
  holder_kind text,
  country text,
  region text,
  public_website text,
  notes text,
  account_id uuid references accounts(id) on delete set null,
  is_deleted boolean not null default false,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rights_holders_canonical_name_nonempty
    check (length(trim(canonical_name)) > 0),
  constraint rights_holders_kind_check
    check (holder_kind is null or holder_kind in (
      'governing_association', 'league', 'tour', 'event_organizer',
      'sanctioning_body', 'commercial_agent', 'federation', 'other'
    ))
);

create unique index if not exists rights_holders_canonical_name_uidx
  on rights_holders (lower(canonical_name))
  where is_deleted = false;
create index if not exists rights_holders_aliases_gin_idx
  on rights_holders using gin (aliases);

create table if not exists property_rights (
  id uuid primary key default gen_random_uuid(),
  property_id uuid not null references properties(id) on delete cascade,
  rights_holder_id uuid not null references rights_holders(id) on delete restrict,
  role text not null,
  is_primary boolean not null default false,
  source_url text,
  source_label text,
  source_accessed_at timestamptz,
  is_deleted boolean not null default false,
  created_by_persona_id text references profiles(user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint property_rights_role_check
    check (role in (
      'governing_association', 'event_organizer', 'league_operator',
      'tour_operator', 'sanctioning_body', 'commercial_agent',
      'co_rights_holder', 'unspecified'
    )),
  constraint property_rights_source_url_check
    check (
      is_deleted = true
      or (source_url is not null and length(trim(source_url)) > 0)
    )
);

create unique index if not exists property_rights_one_primary_uidx
  on property_rights (property_id)
  where is_primary = true and is_deleted = false;
create unique index if not exists property_rights_edge_uidx
  on property_rights (property_id, rights_holder_id, role)
  where is_deleted = false;
create index if not exists property_rights_holder_idx
  on property_rights (rights_holder_id)
  where is_deleted = false;

create or replace function rights_layer_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'rights_holders_set_updated_at_trg'
      and tgrelid = 'rights_holders'::regclass
  ) then
    create trigger rights_holders_set_updated_at_trg
      before update on rights_holders
      for each row execute function rights_layer_set_updated_at();
  end if;
  if not exists (
    select 1 from pg_trigger
    where tgname = 'property_rights_set_updated_at_trg'
      and tgrelid = 'property_rights'::regclass
  ) then
    create trigger property_rights_set_updated_at_trg
      before update on property_rights
      for each row execute function rights_layer_set_updated_at();
  end if;
end;
$$;

alter table sponsorships
  add column if not exists is_category_exclusive boolean not null default false,
  add column if not exists exclusive_category text,
  add column if not exists territory text,
  add column if not exists territory_note text,
  add column if not exists exclusivity_source_url text,
  add column if not exists exclusivity_source_label text,
  add column if not exists exclusivity_source_accessed_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sponsorships_exclusive_category_check'
      and conrelid = 'sponsorships'::regclass
  ) then
    alter table sponsorships add constraint sponsorships_exclusive_category_check
      check (exclusive_category is null or exclusive_category in (
        'financial_services', 'beverages', 'automotive', 'tech',
        'consumer_goods', 'telecom', 'retail', 'healthcare', 'pharma',
        'airlines', 'hotels', 'insurance', 'food', 'apparel', 'gaming',
        'media', 'energy', 'crypto', 'other', 'payments', 'banking',
        'credit_card', 'wireless_carrier', 'beer', 'soft_drink',
        'energy_drink', 'qsr'
      ));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'sponsorships_territory_check'
      and conrelid = 'sponsorships'::regclass
  ) then
    alter table sponsorships add constraint sponsorships_territory_check
      check (territory is null or territory in (
        'global', 'worldwide', 'us', 'ca', 'mx', 'uk', 'eu', 'emea',
        'apac', 'latam', 'mena', 'north_america', 'other'
      ));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'sponsorships_exclusivity_requires_category_check'
      and conrelid = 'sponsorships'::regclass
  ) then
    alter table sponsorships add constraint sponsorships_exclusivity_requires_category_check
      check (is_category_exclusive = false or exclusive_category is not null);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'sponsorships_exclusivity_source_url_check'
      and conrelid = 'sponsorships'::regclass
  ) then
    alter table sponsorships add constraint sponsorships_exclusivity_source_url_check
      check (
        (exclusivity_source_url is null or length(trim(exclusivity_source_url)) > 0)
        and (
          is_category_exclusive = false
          or length(trim(coalesce(exclusivity_source_url, ''))) > 0
        )
      );
  end if;
end;
$$;

create index if not exists sponsorships_exclusivity_lookup_idx
  on sponsorships (property_id, exclusive_category, territory)
  where status = 'active'
    and is_category_exclusive = true
    and is_deleted = false;

alter table ambush_signals
  add column if not exists resolved_brand_id uuid references brands(id) on delete set null,
  add column if not exists resolved_property_id uuid references properties(id) on delete set null,
  add column if not exists market text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'ambush_signals_market_check'
      and conrelid = 'ambush_signals'::regclass
  ) then
    alter table ambush_signals add constraint ambush_signals_market_check
      check (market is null or market in (
        'global', 'worldwide', 'us', 'ca', 'mx', 'uk', 'eu', 'emea',
        'apac', 'latam', 'mena', 'north_america', 'other'
      ));
  end if;
end;
$$;

create index if not exists ambush_signals_resolved_brand_idx
  on ambush_signals (resolved_brand_id)
  where resolved_brand_id is not null;
create index if not exists ambush_signals_resolved_property_idx
  on ambush_signals (resolved_property_id)
  where resolved_property_id is not null;

alter table rights_holders enable row level security;
alter table property_rights enable row level security;
revoke all on table rights_holders, property_rights from public, anon, authenticated;
grant all on table rights_holders, property_rights to service_role;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'rights_holders'
      and policyname = 'rights_holders_service_role'
  ) then
    create policy rights_holders_service_role on rights_holders
      for all to service_role using (true) with check (true);
  end if;
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'property_rights'
      and policyname = 'property_rights_service_role'
  ) then
    create policy property_rights_service_role on property_rights
      for all to service_role using (true) with check (true);
  end if;
end;
$$;
