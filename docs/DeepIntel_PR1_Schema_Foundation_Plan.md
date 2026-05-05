# DeepIntel — PR-1 Plan: Schema Foundation (v2, post-Codex review)

Pre-implementation plan for PR-1 of the Sales Intel + Deal Maintenance spec.
This document is for **Codex review BEFORE any code is written**. v2 folds in
Codex's first-pass review feedback (FK on-delete policy, items/match_items
compatibility, briefings compatibility, profiles.user_id type).

---

## Context

Parent spec: `DeepIntel_SalesIntel_DealMaintenance_Spec.docx` (Codex Cloud
research task d6f6355, May 2026). The spec calls for an 8-PR build sequence
(PR-1 through PR-8). PR-1 is the **schema foundation only** — no API routes,
no UI, no reasoner changes.

The earlier Codex sandbox commit attempted to ship the entire stack as a
single 398-line lump and named the migration `0004`, colliding with the
existing `0004_morning_brief.sql`. That commit was **NOT** applied. PR-1 is
the clean restart.

## Scope (in)

This PR adds **ONE** new migration file containing **FIVE** new tables:

- `accounts` — company-level directory; no PII
- `account_people` — optional public decision-maker records
- `crm_links` — HubSpot/external IDs only; no copied PII
- `item_account_links` — joins items <-> accounts
- `item_owner_recommendations` — per-item suggested owner

Plus the indexes called out in the parent spec section 1.

## Scope (out)

Explicitly **NOT** in this PR:

- `deals`, `deal_tasks`, `reminder_events` (those land in PR-5)
- `/api/accounts/upsert` and any other API routes (PR-3, PR-5, PR-6)
- HubSpot sync (PR-2 — blocked on workspace access anyway)
- UI changes (PR-4)
- Reasoner / prompt changes (PR-3)
- Backfill scripts; tables ship empty
- **No `ALTER TABLE items`** — PR-1 only adds new tables. This is
  intentional to keep `match_items()` (from `0003_pgvector.sql`) and the
  morning brief generator (from `0004_morning_brief.sql`) untouched.

## File layout

New file:

```
supabase/migrations/0005_sales_intel_schema.sql
```

No other files touched. No code changes. No env vars added.

**Migration numbering:** existing migrations are `0001_init.sql`,
`0002_per_persona_actions.sql`, `0003_pgvector.sql`, `0004_morning_brief.sql`.
Next number is `0005`. Confirmed by Codex.

**Naming:** parent spec called this file
`0005_sales_intel_and_deal_maintenance.sql`. Renaming to
`0005_sales_intel_schema.sql` because PR-1 only ships the sales-intel
tables; deal-maintenance tables ship in PR-5 as a separate migration.
Keeping the file name truthful to its contents avoids future confusion.

## Type alignment with existing schema

Critical: existing schema has `profiles.user_id text primary key` (NOT uuid).
All new FKs to profiles must be `text`, not `uuid`. Confirmed in draft below.

| Reference                                       | Type | Why                                          |
|------------------------------------------------|------|----------------------------------------------|
| `crm_links.profile_user_id`                    | text | matches profiles.user_id                     |
| `item_owner_recommendations.recommended_user_id` | text | matches profiles.user_id                     |
| All FKs to `items.id`                          | uuid | items.id is uuid                             |
| All FKs to `accounts.id`                       | uuid | accounts.id is uuid (this migration)         |

## FK on-delete policy (Codex feedback applied)

Rule from Codex review: **cascade for strict children, set null for
references where history should survive parent deletion.**

| FK                                                  | Behavior  | Rationale                                                              |
|-----------------------------------------------------|-----------|------------------------------------------------------------------------|
| `account_people.account_id` -> accounts             | CASCADE   | A person record is meaningless without their company.                  |
| `crm_links.account_id` -> accounts                  | CASCADE   | The link row is meaningless without the account.                       |
| `crm_links.profile_user_id` -> profiles             | SET NULL  | Preserve CRM mapping history even if a persona is removed.             |
| `item_account_links.item_id` -> items               | CASCADE   | Pure join row.                                                         |
| `item_account_links.account_id` -> accounts         | CASCADE   | Pure join row.                                                         |
| `item_owner_recommendations.item_id` -> items       | CASCADE   | Recommendation is strictly per-item.                                   |
| `item_owner_recommendations.recommended_user_id` -> profiles | SET NULL | Preserve recommendation even if the recommended persona is removed. |

## Migration contents (proposed)

```sql
-- 0005_sales_intel_schema.sql
-- Sales Intel foundation (PR-1 of the Sales Intel + Deal Maintenance spec).
-- Adds account directory + CRM link tables + item->account joins.
-- Deal-lifecycle tables (deals, deal_tasks, reminder_events) ship in PR-5.

-- 1) Account directory (company-level, no PII)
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

-- 2) Optional public decision-maker records (public metadata only)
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
  updated_at timestamptz default now(),
  unique(account_id, full_name, coalesce(title, ''))
);

create index if not exists account_people_account_idx on account_people(account_id);
create index if not exists account_people_name_idx on account_people(full_name);

-- 3) HubSpot / CRM linkage (external IDs only)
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
  updated_at timestamptz default now(),
  unique(provider, external_company_id, coalesce(external_contact_id, ''))
);

create index if not exists crm_links_account_idx on crm_links(account_id);
create index if not exists crm_links_owner_idx on crm_links(external_owner_id);

-- 4) Item <-> account linking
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

-- 5) Per-item ownership recommendation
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
```

## Dependencies / assumptions

- `profiles` table exists (from `0001_init.sql`) — `profile_user_id` and
  `recommended_user_id` are `text` (matches profiles.user_id PK type).
- `items` table exists (from `0001_init.sql`) — `item_id` columns are `uuid`.
- `uuid-ossp` extension is enabled (from `0001_init.sql`).
- `match_items()` RPC (from `0003_pgvector.sql`) is **not** touched. PR-1
  does not ALTER items.
- `briefings` table (extended in `0004_morning_brief.sql`) is **not**
  touched.
- All tables use `create if not exists` so re-running is safe.

## Acceptance criteria

1. Migration runs cleanly in Supabase SQL Editor with zero errors.
2. Re-running the migration is a no-op (idempotent).
3. All FKs resolve (no orphaned references; profiles + items present).
4. **`match_items()` RPC still callable, returns same columns it did before.**
   Smoke test: run a search via `/api/search` and confirm response shape
   unchanged.
5. **Morning brief generator still works.** Smoke test: hit
   `/api/briefing/steve` and confirm 200 + briefing content present.
6. **FK on-delete behaviors verified:**
   - Insert account + account_people row; delete account; account_people
     row gone (cascade).
   - Insert account + crm_links row with profile_user_id set; delete the
     profile; crm_links row remains, profile_user_id is NULL (set null).
   - Same pattern for `item_owner_recommendations.recommended_user_id`.
7. `npm run type-check` passes.
8. `npm run lint` passes.
9. `npm run build` passes.
10. Existing routes (`/api/feed`, `/api/search`, `/api/briefing/[userId]`)
    return 200 and behave identically.
11. Cron route (`/api/cron/refresh-sources`) runs without regression.

## Risks + open questions for next Codex review pass

1. **`account_people` in PR-1 vs deferred?** Steve flagged
   privacy/congressional-oversight concerns around decision-maker contact
   info. Table ships empty by default with `pii_level` defaulting to
   `'public_profile_only'`. **Proposed answer:** ship it now, gated by
   convention (no API route inserts into it in PR-1; first writes wait for
   a privacy-review checkpoint before PR-3). Confirm or push back.
2. **`crm_links.profile_user_id` nullable?** Yes — a CRM owner may not yet
   map to a DeepIntel persona. Confirmed.
3. **`owner_email_hash` ship now or later?** Ship now. Unused until PR-2
   but adding it now keeps migration history linear; deferring would mean
   an extra ALTER TABLE.
4. **`is_anchor` CHECK constraint against the anchor list?** No. Anchors
   change; enforce in code/admin tooling, not DDL.
5. **`pg_trgm` + gin trigram index now or in PR-3?** Defer to PR-3. PR-1
   doesn't query by similar-name, only by exact `canonical_name`.

## Test plan (manual)

Before merging the PR:

1. Run the migration in a fresh Supabase project — confirm zero errors.
2. Run it a second time — confirm idempotent (no errors, no duplicate
   objects).
3. `\dt` in psql — confirm 5 new tables exist.
4. Insert a smoke-test row into `accounts`; confirm it persists.
5. Run `npm run build`, `npm run type-check`, `npm run lint` — all green.
6. Hit the dev server, confirm `/api/feed`, `/api/search`, and
   `/api/briefing/steve` still return 200.
7. Run the FK on-delete behavior tests listed in acceptance criterion #6.

## What I want from Codex (this pass)

Review this **plan**, not code. Specifically:

- Does the FK on-delete table match Codex's earlier guidance correctly?
- Are the acceptance criteria sufficient to catch regressions in
  `match_items()` and morning brief?
- Any remaining hidden dependencies on existing tables I missed?
- Resolve any of the 5 open questions that have a clear best answer.

**DO NOT write code. DO NOT apply changes to the repo. Plan review only.**

---

*DeepIntel PR-1 Plan v2 — May 4, 2026 — pre-implementation review draft.*
