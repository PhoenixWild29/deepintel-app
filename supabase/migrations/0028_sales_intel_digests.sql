-- 0028_sales_intel_digests.sql
-- Workstream G: retained, file-output-only sales intelligence digests.

create table if not exists sales_intel_digests (
  id uuid primary key default uuid_generate_v4(),
  digest_date date not null,
  generation_mode text not null,
  file_name text not null,
  markdown text not null,
  source_window_start timestamptz not null,
  source_window_end timestamptz not null,
  section_counts jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint sales_intel_digests_mode_check
    check (generation_mode in ('scheduled', 'on_demand'))
);

create unique index if not exists sales_intel_digests_scheduled_day_idx
  on sales_intel_digests(digest_date)
  where generation_mode = 'scheduled';

create index if not exists sales_intel_digests_created_idx
  on sales_intel_digests(created_at desc);

alter table sales_intel_digests enable row level security;

drop policy if exists sales_intel_digests_service_role on sales_intel_digests;
create policy sales_intel_digests_service_role on sales_intel_digests
  for all to service_role using (true) with check (true);
