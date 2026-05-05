-- 0008_deal_lifecycle.sql
-- Deal-lifecycle foundation (PR-5/6 of the Sales Intel + Deal
-- Maintenance spec). Schema for tracking sponsorship deal lifecycles,
-- per-deal renewal tasks, and reminder/escalation events. Pairs with
-- the heuristic resolver tables from 0005_sales_intel_schema.sql.
--
-- FK on-delete policy (same rule as PR-1):
--   strict children/joins  -> CASCADE
--   history-bearing refs   -> SET NULL
--
-- Expression-based uniqueness (coalesce on nullable columns) goes in
-- a CREATE UNIQUE INDEX, not an inline UNIQUE() constraint — Postgres
-- rejects function calls inside UNIQUE().

-- 1) deals — master deal registry
create table if not exists deals (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid not null references accounts(id) on delete cascade,
  deal_name text not null,
  deal_type text not null default 'sponsorship',
  status text not null default 'active',
  start_date date,
  end_date date,
  renewal_target_date date,
  source_item_id uuid references items(id) on delete set null,
  crm_provider text default 'hubspot',
  crm_deal_id text,
  amount numeric(14,2),
  currency text default 'USD',
  notes text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create unique index if not exists deals_unique_idx
  on deals(account_id, deal_name, coalesce(start_date, '1900-01-01'::date));

create index if not exists deals_account_idx on deals(account_id);
create index if not exists deals_end_date_idx on deals(end_date);
create index if not exists deals_renewal_target_idx on deals(renewal_target_date);
create index if not exists deals_status_idx on deals(status);

-- 2) deal_tasks — follow-up and renewal tasks per deal
create table if not exists deal_tasks (
  id uuid primary key default uuid_generate_v4(),
  deal_id uuid not null references deals(id) on delete cascade,
  assigned_user_id text references profiles(user_id) on delete set null,
  task_type text not null,
  due_date date not null,
  completed_at timestamptz,
  status text not null default 'open',
  source text not null default 'system',
  crm_task_id text,
  last_follow_up_at timestamptz,
  escalation_state text default 'none',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- One open renewal task per deal at a time. Allow re-creation after
-- completion; this index enforces uniqueness only on open ones.
create unique index if not exists deal_tasks_one_open_renewal_per_deal
  on deal_tasks(deal_id, task_type)
  where status = 'open' and task_type = 'renewal_outreach';

create index if not exists deal_tasks_due_idx on deal_tasks(due_date, status);
create index if not exists deal_tasks_assigned_idx on deal_tasks(assigned_user_id, status);

-- 3) reminder_events — auditable record of every reminder/escalation
-- TODO(governance): retention policy in PR-8. This table grows
-- unbounded for v0.1; the daily cron returns the total count in its
-- response so growth is visible in logs.
create table if not exists reminder_events (
  id uuid primary key default uuid_generate_v4(),
  deal_id uuid not null references deals(id) on delete cascade,
  task_id uuid references deal_tasks(id) on delete set null,
  user_id text references profiles(user_id) on delete set null,
  event_type text not null,
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  channel text default 'in_app',
  status text not null default 'pending',
  error_message text,
  created_at timestamptz default now()
);

create index if not exists reminder_events_sched_idx on reminder_events(scheduled_for, status);
create index if not exists reminder_events_deal_idx on reminder_events(deal_id);
