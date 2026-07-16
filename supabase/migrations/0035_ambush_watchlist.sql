-- 0035_ambush_watchlist.sql -- AR-4 beer competitor gating.

alter table ambush_categories
  add column if not exists context_terms text[] not null default '{}'::text[];

update ambush_categories
set context_terms = array[
  'soccer',
  'football',
  'futbol',
  'World Cup',
  'FIFA',
  'watch party',
  'match'
]::text[]
where id = 'beer';

create table if not exists ambush_watchlist (
  id          uuid primary key default gen_random_uuid(),
  category_id text not null references ambush_categories(id) on delete cascade,
  brand       text not null,
  stratum     text not null
                check (stratum in ('super', 'strong', 'mid', 'small', 'boutique')),
  weight      numeric not null,
  aliases     text[] not null default '{}'::text[],
  active      boolean not null default true,
  notes       text not null default '',
  created_at  timestamptz not null default now()
);

create unique index if not exists ambush_watchlist_category_brand_uidx
  on ambush_watchlist (category_id, lower(brand));

alter table ambush_watchlist enable row level security;

-- Authenticated users may inspect the curated field. With no INSERT, UPDATE,
-- or DELETE policy, all writes remain service-role-only.
drop policy if exists ambush_watchlist_authenticated_read on ambush_watchlist;
create policy ambush_watchlist_authenticated_read
  on ambush_watchlist
  for select
  to authenticated
  using (true);

-- The U.S.-market competitive field approved for the beer category. Stella
-- Artois, Rolling Rock, and Landshark are excluded because they are AB InBev brands.
insert into ambush_watchlist (
  category_id, brand, stratum, weight, aliases, notes
)
values
  ('beer', 'Modelo', 'super', 8, array['Modelo Especial', 'Casa Modelo']::text[], ''),
  ('beer', 'Corona', 'super', 8, '{}'::text[], ''),
  ('beer', 'Coors Light', 'super', 8, array['Coors']::text[], ''),
  ('beer', 'Miller Lite', 'super', 8, array['Miller']::text[], ''),
  ('beer', 'Heineken', 'super', 8, '{}'::text[], ''),
  ('beer', 'Guinness', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Tecate', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Dos Equis', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Pacifico', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Victoria', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Blue Moon', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Yuengling', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Pabst Blue Ribbon', 'strong', 5, array['PBR']::text[], ''),
  ('beer', 'Lagunitas', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Sam Adams', 'strong', 5, '{}'::text[], ''),
  ('beer', 'Firestone Walker', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Sierra Nevada', 'mid', 2, '{}'::text[], ''),
  ('beer', 'New Belgium', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Founders', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Shiner', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Narragansett', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Genesee', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Athletic Brewing', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Bell''s', 'mid', 2, '{}'::text[], ''),
  ('beer', 'Los Angeles Ale Works', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Brooklyn Brewery', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Austin Beerworks', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Saint Arnold Brewing Company', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Monday Night Brewing', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Rhinegeist Brewery', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Revolution Brewing', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Surly Brewing', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Fremont Brewing', 'small', 1, '{}'::text[], 'seed, unverified'),
  ('beer', 'Harpoon Brewery', 'small', 1, '{}'::text[], 'seed, unverified')
on conflict do nothing;
