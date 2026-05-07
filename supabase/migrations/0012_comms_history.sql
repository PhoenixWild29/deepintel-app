-- 0012_comms_history.sql
-- CH-1 of the Strategic Revenue Engine extension series.
--
-- Comms History is the substantive content store for approved
-- Outreach.mds drafts. It is INTENTIONALLY a separate table from
-- audit_log: audit_log records that an approval event happened
-- (forensic metadata only — never stores raw generated content);
-- comms_history records what was sent (the verbatim Outreach.mds).
-- Both rows reference the same correlation_id so they join cleanly.
--
-- FK on-delete policy (per spec + Codex review):
--   account_id  → SET NULL (history outlives account deletion)
--   item_id     → SET NULL (history outlives item-cron pruning)
--   persona_id  → CASCADE (an approver delete is a re-seed event;
--                          historic attribution becomes meaningless)
--
-- Hash format CHECK constraints protect future writers from sending
-- malformed values; the route also validates, but DB-side enforcement
-- means a direct service-role write or admin-tool insert can't bypass.

create table if not exists comms_history (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid references accounts(id) on delete set null,
  item_id uuid references items(id) on delete set null,
  persona_id text not null references profiles(user_id) on delete cascade,
  outreach_markdown text not null,
  subject text,
  angle_summary text,
  implementation_md_hash text,
  outreach_md_hash text not null,
  correlation_id uuid,
  created_at timestamptz default now()
);

alter table comms_history
  drop constraint if exists comms_history_outreach_markdown_nonempty;
alter table comms_history
  add constraint comms_history_outreach_markdown_nonempty
  check (length(trim(outreach_markdown)) > 0);

alter table comms_history
  drop constraint if exists comms_history_implementation_hash_check;
alter table comms_history
  add constraint comms_history_implementation_hash_check
  check (implementation_md_hash is null or implementation_md_hash ~ '^[0-9a-f]{16}$');

alter table comms_history
  drop constraint if exists comms_history_outreach_hash_check;
alter table comms_history
  add constraint comms_history_outreach_hash_check
  check (outreach_md_hash ~ '^[0-9a-f]{16}$');

create index if not exists comms_history_account_idx
  on comms_history(account_id, created_at desc) where account_id is not null;

create index if not exists comms_history_item_idx
  on comms_history(item_id, created_at desc) where item_id is not null;

create index if not exists comms_history_correlation_idx
  on comms_history(correlation_id) where correlation_id is not null;

-- B4a posture: RLS on, service-role-only.
alter table comms_history enable row level security;
drop policy if exists comms_history_service_role on comms_history;
create policy comms_history_service_role on comms_history
  for all to service_role using (true) with check (true);
