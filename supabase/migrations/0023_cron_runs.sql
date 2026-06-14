-- Migration 0023 — operational cron run-log.
--
-- Motivation: the Anthropic credit balance silently hit zero and the
-- every-4-hour refresh-sources cron kept returning HTTP 200 with
-- ok:true while errors=30 / scored=0 / inserted=0. Nothing new was
-- stored for ~2 weeks and the briefing/feed (72h window) went blank,
-- with no signal anywhere. This table persists one row per cron run so
-- /api/health can report freshness and an alert can fire on failure.
--
-- A run is "successful" ONLY when ok = true AND errors = 0 — the health
-- reader keys off that, so an ok:true-but-errored run (the exact
-- incident) does NOT look fresh.
--
-- Only the service-role client reads/writes this table (cron routes +
-- the health endpoint). RLS is enabled with a service-role-only policy,
-- mirroring oversight_flags / knowledge_items.

create table if not exists cron_runs (
  id uuid primary key default uuid_generate_v4(),
  job text not null,
  ok boolean not null,
  errors integer not null default 0,
  sample_error text,
  summary jsonb not null default '{}'::jsonb,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  duration_ms integer,
  constraint cron_runs_job_check
    check (job in ('refresh-sources', 'deals-maintenance'))
);

create index if not exists cron_runs_job_finished_idx
  on cron_runs (job, finished_at desc);

alter table cron_runs enable row level security;
drop policy if exists cron_runs_service_role on cron_runs;
create policy cron_runs_service_role on cron_runs
  for all to service_role using (true) with check (true);
