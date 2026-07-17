-- 0041_activation_readings.sql -- AR-13 data-driven Activation Quality.

create table if not exists activation_readings (
  id                uuid primary key default gen_random_uuid(),
  category_id       text not null references ambush_categories(id) on delete cascade,
  headline          text not null default '',
  assets             text not null default '',
  landing            text not null default '',
  quality            text not null check (quality in ('strong', 'diluted', 'at_risk')),
  integration_score  integer check (
    integration_score is null or (integration_score between 0 and 100)
  ),
  placement_count    integer check (placement_count is null or placement_count >= 0),
  reading_date       date not null,
  note               text not null default '',
  created_by         text not null default '',
  created_at         timestamptz not null default now()
);

create index if not exists activation_readings_category_date_idx
  on activation_readings (category_id, reading_date desc);

alter table activation_readings enable row level security;

-- Authenticated personas may inspect curated activation readings. With no
-- INSERT, UPDATE, or DELETE policy, writes remain service-role-only.
drop policy if exists activation_readings_authenticated_read on activation_readings;
create policy activation_readings_authenticated_read
  on activation_readings
  for select
  to authenticated
  using (true);

-- Directional launch-copy seeds preserve the existing panel while the first
-- live activation-tracking readings are gathered.
insert into activation_readings (
  category_id, headline, assets, landing, quality, integration_score,
  placement_count, reading_date, note, created_by
)
select
  'payments',
  'Visa, Bank of America World Cup sweepstakes + cashless stadiums',
  'Auto-entry on every qualifying BofA Visa purchase (Mar 20–Apr 20, 2026, no minimum, no registration), mail-in path; hospitality-package prizes. Visa-only acceptance in stadiums and fan zones.',
  'Strong distribution and clean rights, but out-shouted: a non-sponsor took 12.9% of the conversation. Distribution is winning; share of voice is not.',
  'diluted', 70, 18, '2026-07-10',
  'Seeded from launch copy pending live activation tracking', 'seed'
where not exists (
  select 1 from activation_readings
  where category_id = 'payments' and reading_date = '2026-07-10' and created_by = 'seed'
);

insert into activation_readings (
  category_id, headline, assets, landing, quality, integration_score,
  placement_count, reading_date, note, created_by
)
select
  'apparel',
  'Adidas, match ball, referee kits, national-team outfitting',
  'Category-exclusive apparel and match-ball rights; roughly $351M for the 2010 and 2014 tournaments.',
  'Owns the pitch but not the feed. Adidas''s assets are on every field, yet a non-sponsor takes double the online buzz. The gap is creative and cultural, not rights.',
  'at_risk', 55, 12, '2026-07-10',
  'Seeded from launch copy pending live activation tracking', 'seed'
where not exists (
  select 1 from activation_readings
  where category_id = 'apparel' and reading_date = '2026-07-10' and created_by = 'seed'
);

insert into activation_readings (
  category_id, headline, assets, landing, quality, integration_score,
  placement_count, reading_date, note, created_by
)
select
  'beer',
  'Budweiser, official beer category of the men''s World Cup',
  'Category exclusivity held continuously since 1986.',
  'Longest-held rights in the set, yet the most lopsided loss of voice. A single guerrilla stunt erased decades of category ownership in the conversation. The strongest case for real-time monitoring.',
  'at_risk', 30, 4, '2026-07-10',
  'Seeded from launch copy pending live activation tracking', 'seed'
where not exists (
  select 1 from activation_readings
  where category_id = 'beer' and reading_date = '2026-07-10' and created_by = 'seed'
);
