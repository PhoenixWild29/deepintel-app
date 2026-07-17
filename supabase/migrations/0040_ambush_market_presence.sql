-- 0040_ambush_market_presence.sql -- AR-12 market-by-market competitor presence.

create table if not exists ambush_market_presence (
  id          uuid primary key default gen_random_uuid(),
  category_id text not null references ambush_categories(id) on delete cascade,
  brand       text not null,
  market      text not null,
  intensity   integer not null check (intensity between 1 and 5),
  note        text not null default '',
  created_at  timestamptz not null default now()
);

create unique index if not exists ambush_market_presence_category_brand_market_uidx
  on ambush_market_presence (category_id, lower(brand), market);
create index if not exists ambush_market_presence_category_market_idx
  on ambush_market_presence (category_id, market);

alter table ambush_market_presence enable row level security;

-- Authenticated users may inspect the curated market field. With no INSERT,
-- UPDATE, or DELETE policy, all writes remain service-role-only.
drop policy if exists ambush_market_presence_authenticated_read on ambush_market_presence;
create policy ambush_market_presence_authenticated_read
  on ambush_market_presence
  for select
  to authenticated
  using (true);

-- Beer-market intensities are researched estimates pending field verification.
-- They are defensible directional inputs, not an exhaustive census.
insert into ambush_market_presence (category_id, brand, market, intensity, note)
values
  ('beer', 'Modelo', 'la', 5, 'exclusive cerveza of Inter Miami, LAFC, Atlanta United'),
  ('beer', 'Modelo', 'sf', 4, ''),
  ('beer', 'Modelo', 'sea', 3, ''),
  ('beer', 'Modelo', 'kc', 2, ''),
  ('beer', 'Modelo', 'dal', 4, ''),
  ('beer', 'Modelo', 'hou', 5, ''),
  ('beer', 'Modelo', 'atl', 5, 'exclusive cerveza of Inter Miami, LAFC, Atlanta United'),
  ('beer', 'Modelo', 'mia', 5, 'exclusive cerveza of Inter Miami, LAFC, Atlanta United'),
  ('beer', 'Modelo', 'nyc', 5, 'MetLife final, densest OOH battleground'),
  ('beer', 'Modelo', 'phi', 3, ''),
  ('beer', 'Modelo', 'bos', 2, ''),
  ('beer', 'Corona', 'la', 5, ''),
  ('beer', 'Corona', 'sf', 4, ''),
  ('beer', 'Corona', 'sea', 2, ''),
  ('beer', 'Corona', 'kc', 2, ''),
  ('beer', 'Corona', 'dal', 4, ''),
  ('beer', 'Corona', 'hou', 4, ''),
  ('beer', 'Corona', 'atl', 3, ''),
  ('beer', 'Corona', 'mia', 5, ''),
  ('beer', 'Corona', 'nyc', 5, 'MetLife final, densest OOH battleground'),
  ('beer', 'Corona', 'phi', 3, ''),
  ('beer', 'Corona', 'bos', 2, ''),
  ('beer', 'Tecate', 'la', 5, ''),
  ('beer', 'Tecate', 'sf', 4, ''),
  ('beer', 'Tecate', 'sea', 2, ''),
  ('beer', 'Tecate', 'kc', 2, ''),
  ('beer', 'Tecate', 'dal', 5, ''),
  ('beer', 'Tecate', 'hou', 5, ''),
  ('beer', 'Tecate', 'atl', 3, ''),
  ('beer', 'Tecate', 'mia', 4, ''),
  ('beer', 'Tecate', 'nyc', 5, 'MetLife final, densest OOH battleground'),
  ('beer', 'Tecate', 'phi', 2, ''),
  ('beer', 'Tecate', 'bos', 2, ''),
  ('beer', 'Coors Light', 'kc', 4, ''),
  ('beer', 'Coors Light', 'bos', 4, ''),
  ('beer', 'Coors Light', 'sea', 4, ''),
  ('beer', 'Coors Light', 'phi', 3, ''),
  ('beer', 'Miller Lite', 'kc', 4, ''),
  ('beer', 'Miller Lite', 'bos', 3, ''),
  ('beer', 'Miller Lite', 'sea', 4, ''),
  ('beer', 'Miller Lite', 'phi', 4, ''),
  ('beer', 'Heineken', 'nyc', 3, ''),
  ('beer', 'Heineken', 'la', 3, ''),
  ('beer', 'Heineken', 'mia', 3, ''),
  ('beer', 'Heineken', 'atl', 2, ''),
  ('beer', 'Guinness', 'nyc', 3, ''),
  ('beer', 'Guinness', 'la', 2, ''),
  ('beer', 'Guinness', 'mia', 3, ''),
  ('beer', 'Guinness', 'atl', 2, '')
on conflict do nothing;
