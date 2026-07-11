-- 0030_digideck_engagement_signals.sql
-- Workstream C parser-only DigiDeck engagement signal storage.

create table if not exists engagement_signals (
  id uuid primary key default uuid_generate_v4(),
  external_id text not null unique,
  source_category text not null default 'digideck',
  account_id uuid references accounts(id) on delete set null,
  recipient_name text,
  recipient_email text,
  company_name text,
  deck_name text not null,
  deck_version text,
  viewed_at timestamptz not null,
  total_dwell_seconds integer not null,
  page_dwell jsonb not null default '[]'::jsonb,
  parser_version text not null,
  raw_message_hash text not null,
  created_at timestamptz not null default now(),
  constraint engagement_signals_source_check check (source_category = 'digideck'),
  constraint engagement_signals_dwell_check check (total_dwell_seconds >= 0),
  constraint engagement_signals_page_dwell_array_check check (jsonb_typeof(page_dwell) = 'array')
);

create index if not exists engagement_signals_account_viewed_idx
  on engagement_signals(account_id, viewed_at desc);

create index if not exists engagement_signals_viewed_idx
  on engagement_signals(viewed_at desc);

alter table engagement_signals enable row level security;
drop policy if exists engagement_signals_service_role on engagement_signals;
create policy engagement_signals_service_role on engagement_signals
  for all to service_role using (true) with check (true);
