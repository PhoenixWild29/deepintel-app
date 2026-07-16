-- 0037_ambush_signal_assets.sql -- AR-7 captured creative metadata.

create table if not exists ambush_signal_assets (
  id             uuid primary key default gen_random_uuid(),
  signal_id      uuid not null references ambush_signals(id) on delete cascade,
  kind           text not null check (kind in ('image', 'video', 'page', 'other')),
  url            text not null,
  caption        text not null default '',
  source_channel text not null default '',
  verified       boolean not null default false,
  captured_at    timestamptz not null default now(),
  created_at     timestamptz not null default now()
);

create index if not exists ambush_signal_assets_signal_idx
  on ambush_signal_assets (signal_id);

create unique index if not exists ambush_signal_assets_signal_url_uidx
  on ambush_signal_assets (signal_id, url);

alter table ambush_signal_assets enable row level security;

-- Authenticated users may inspect captured creative. With no INSERT, UPDATE,
-- or DELETE policy, all writes remain service-role-only.
drop policy if exists ambush_signal_assets_authenticated_read on ambush_signal_assets;
create policy ambush_signal_assets_authenticated_read
  on ambush_signal_assets
  for select
  to authenticated
  using (true);
