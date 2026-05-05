-- 0005_sales_intel_schema.sql
-- Sales Intel foundation (PR-1 of the Sales Intel + Deal Maintenance spec).
--
-- Adds account directory + CRM link tables + item->account joins. No
-- API surface, no UI, no reasoner changes — schema only. Deal-lifecycle
-- tables (deals, deal_tasks, reminder_events) ship in PR-5; HubSpot sync
-- ships in PR-2 once workspace access is available.
--
-- FK on-delete policy: cascade for strict children/join rows, set null
-- for references where history should survive parent deletion. See the
-- per-FK rationale in DeepIntel_PR1_Schema_Foundation_Plan.md.
--
-- accounts.domain is intentionally NOT unique — domain matching is
-- ambiguous (subsidiaries, brand-vs-corp domains) and PR-3 will resolve
-- via the heuristic resolver, not via DB uniqueness.

-- 1) Account directory (company-level, no PII).
create table if not exists accounts (
  id uuid primary key default uuid_generate_v4(),
  canonical_name text not null unique,
  domain text,
  industry text,
  region text,
  is_anchor boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists accounts_name_idx on accounts(canonical_name);
create index if not exists accounts_domain_idx on accounts(domain);

-- 2) Optional public decision-maker records (public metadata only).
-- pii_level defaults to 'public_profile_only' as a contract reminder;
-- writes are gated by privacy review before PR-3.
create table if not exists account_people (
  id uuid primary key default uuid_generate_v4(),
  account_id uuid not null references accounts(id) on delete cascade,
  full_name text not null,
  title text,
  linkedin_url text,
  source_url text,
  source_confidence numeric(3,2) default 0.50,
  pii_level text default 'public_profile_only',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- Function-based uniqueness (coalesce on nullable title) goes in a unique
-- index, not an inline table constraint — Postgres rejects function calls
-- inside UNIQUE (...).
create unique index if not exists account_people_unique_idx
  on account_people(account_id, full_name, coalesce(title, ''));

create index if not exists account_people_account_idx on account_people(account_id);
create index if not exists account_people_name_idx on account_people(full_name);

-- 3) HubSpot / CRM linkage. External IDs only — never copy CRM PII into
-- this table. owner_email_hash is reserved for PR-2 sync (kept here to
-- keep migration history linear).
create table if not exists crm_links (
  id uuid primary key default uuid_generate_v4(),
  provider text not null default 'hubspot',
  account_id uuid references accounts(id) on delete cascade,
  profile_user_id text references profiles(user_id) on delete set null,
  external_company_id text,
  external_contact_id text,
  external_owner_id text,
  owner_name_cache text,
  owner_email_hash text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create unique index if not exists crm_links_unique_idx
  on crm_links(provider, external_company_id, coalesce(external_contact_id, ''));

create index if not exists crm_links_account_idx on crm_links(account_id);
create index if not exists crm_links_owner_idx on crm_links(external_owner_id);

-- 4) Item <-> account join. Pure association — cascade both directions.
create table if not exists item_account_links (
  id uuid primary key default uuid_generate_v4(),
  item_id uuid not null references items(id) on delete cascade,
  account_id uuid not null references accounts(id) on delete cascade,
  link_type text not null default 'mentioned',
  confidence numeric(3,2) not null default 0.50,
  resolver text not null default 'heuristic',
  created_at timestamptz default now(),
  unique(item_id, account_id, link_type)
);

create index if not exists item_account_links_item_idx on item_account_links(item_id);
create index if not exists item_account_links_account_idx on item_account_links(account_id);

-- 5) Per-item ownership recommendation. Item delete cascades; profile
-- delete sets recommended_user_id null so the recommendation history
-- survives persona removal.
create table if not exists item_owner_recommendations (
  id uuid primary key default uuid_generate_v4(),
  item_id uuid not null references items(id) on delete cascade unique,
  recommended_user_id text references profiles(user_id) on delete set null,
  recommended_owner_source text not null default 'crm_owner',
  confidence numeric(3,2) not null default 0.50,
  reason text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
