-- 0038_mindshare_readings.sql -- AR-10 survey attribution ground truth.

create table if not exists mindshare_readings (
  id           uuid primary key default gen_random_uuid(),
  category_id  text not null references ambush_categories(id) on delete cascade,
  territory    text not null default 'US',
  pct_correct  numeric not null check (pct_correct >= 0 and pct_correct <= 100),
  sample_size  integer check (sample_size is null or sample_size > 0),
  method       text not null default 'survey' check (method in ('survey', 'inferred')),
  reading_date date not null,
  notes        text not null default '',
  created_by   text not null default '',
  created_at   timestamptz not null default now()
);

create index if not exists mindshare_readings_category_date_idx
  on mindshare_readings (category_id, reading_date desc);

alter table mindshare_readings enable row level security;

-- Authenticated personas may read attribution evidence. With no INSERT,
-- UPDATE, or DELETE policy, writes remain service-role-only.
drop policy if exists mindshare_readings_authenticated_read on mindshare_readings;
create policy mindshare_readings_authenticated_read
  on mindshare_readings
  for select
  to authenticated
  using (true);

-- One honestly labeled illustrative input until the first real survey wave.
insert into mindshare_readings (
  category_id, territory, pct_correct, sample_size, method,
  reading_date, notes, created_by
)
select
  'beer', 'US', 61, null, 'survey', '2026-07-10',
  'Seeded illustrative reading pending first real survey wave', 'seed'
where not exists (
  select 1
  from mindshare_readings
  where category_id = 'beer'
    and territory = 'US'
    and pct_correct = 61
    and method = 'survey'
    and reading_date = '2026-07-10'
    and created_by = 'seed'
);
