-- 0042_buy_signals.sql
-- Independent buy-signal detection output for the daily digest.

create table if not exists buy_signals (
  id uuid primary key default uuid_generate_v4(),
  external_id text not null unique,
  signal_type text not null,
  organization text,
  what_happened text not null,
  source_name text not null,
  source_url text not null,
  published_at timestamptz not null,
  relevant_passage text,
  query_key text not null,
  query_text text not null,
  created_at timestamptz not null default now(),
  constraint buy_signals_type_check check (signal_type in (
    'executive_move',
    'venue_project',
    'budget_increase',
    'filing_mention',
    'agency_change',
    'product_launch',
    'expansion'
  ))
);

create index if not exists buy_signals_published_idx
  on buy_signals (published_at desc);

create index if not exists buy_signals_type_published_idx
  on buy_signals (signal_type, published_at desc);

alter table buy_signals enable row level security;
drop policy if exists buy_signals_service_role on buy_signals;
create policy buy_signals_service_role on buy_signals
  for all to service_role using (true) with check (true);

alter table cron_runs drop constraint if exists cron_runs_job_check;
alter table cron_runs add constraint cron_runs_job_check
  check (job in ('refresh-sources', 'deals-maintenance', 'refresh-buy-signals'));
