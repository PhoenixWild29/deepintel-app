-- Migration 0044: classify failed cron runs without exposing provider details.
-- Nullable so existing rows and non-Anthropic failures remain valid.

alter table cron_runs
  add column if not exists failure_reason text;

comment on column cron_runs.failure_reason is
  'Safe failure classification: anthropic_auth, anthropic_quota, or unknown.';
