# Multi-Agent Working Conventions

Two or more agents now build in this repo in parallel (the ambush-marketing workstream and the sales-intelligence workstream). Parallel work has already produced two collisions. This document exists so the third one does not happen.

## Known collisions to date

1. **Duplicate migration number 0035.** Both `0035_ambush_watchlist.sql` and `0035_digest_email_delivery.sql` exist. Both are applied in production and both are idempotent, so nothing is broken, but the ordering is ambiguous to any tooling that sorts by filename.
2. **Shared source-registry budget.** `SOURCE_AGENTS` in `src/lib/sources/index.ts` and the Reasoner's `MAX_PER_RUN` form a fixed budget. Two agents independently promoting their own sources into tier 1 will silently starve each other's work, with no error and no failing test.

## Rule 1: migration numbers are allocated in blocks

Do not simply take "the next number." Two agents branching at the same time will both pick it.

| Block | Owner | Next free |
|---|---|---|
| 0044 to 0059 | Ambush marketing workstream | 0051 |
| 0060 to 0079 | Sales intelligence workstream | 0063 |
| 0080+ | Unallocated, claim a block before use | — |

Allocated so far in these blocks: Ambush migrations `0044` through `0050`, `0060_sales_intel_digest_items.sql`, `0061` (held by the unmerged `agent/organization-resolution` branch), and `0062_owner_override_server_only.sql`.

Every prompt that creates a migration must state the number it intends to use, and the agent must verify against `main` that the number is free before writing the file. Update the "next free" column in this table in the same pull request that adds the migration.

**Never renumber a migration that has already been applied in production.** The 0035 duplicate stays as it is. Fix the convention going forward, not the history.

## Rule 2: shared surfaces require an explicit note

These files are shared. A change to any of them must be called out in the pull request description, naming what was changed and why, so the other workstream can see it:

- `src/lib/sources/index.ts` (the source registry, tiers and caps)
- `src/lib/reasoner.ts` (`MAX_PER_RUN`, tier reservations, scoring selection)
- `src/lib/ambush-store.ts` and `src/lib/ambush-landscape.ts` (shared read helpers)
- `src/components/DeepIntelApp.tsx` (the main app shell and navigation)
- `src/middleware.ts` (the auth gate; changes here should be rare and deliberate)
- `src/types/index.ts` (shared types, especially `PersonaId`)

## Rule 3: the scoring budget is a shared resource

`MAX_PER_RUN` in `src/lib/reasoner.ts` caps how many items are scored per run. Source caps and tier assignments compete for that budget. Before promoting a source to tier 1 or raising a cap:

1. Sum the tier 1 caps and confirm the total leaves room for tier 2 to be reached.
2. Check whether the other workstream owns sources in the tier you are changing.
3. State the before and after tier composition in the pull request description.

Raising `MAX_PER_RUN` itself increases Anthropic spend and must not be done without explicit human approval. Credits ran out once already (2026-07-28) and cost three days of silent data loss with no alert anywhere.

## Rule 4: code merged is not the same as database applied

Several features have shipped code that did nothing until someone ran SQL by hand. This has happened at least three times, and once (the `ryan` and `michael` personas) it failed silently for weeks with no error anywhere.

Any pull request containing a migration must state in its description:

- the migration number,
- whether it must run **before** merge (the code reads the new table or column) or **after** merge (the code tolerates both states),
- and the verification query with its expected result.

Paste the full migration SQL into the pull request description as well. The person running it should not have to go fetch the file.

## Rule 5: purely additive by default

Do not remove, reduce, cap, downgrade or trade away an existing source, query, window, limit, rendered section or capability in order to satisfy a new requirement. If a constraint can only be met by reducing something that exists, stop and report the tradeoff for a human decision rather than choosing.

## Rule 6: revoke Supabase defaults before granting exact privileges

Supabase grants `service_role` broad default privileges on new tables in the public schema. Revoking only from `public`, `anon`, and `authenticated` does not remove that grant, so a later column-level grant does not actually restrict updates.

Every migration that creates a table must revoke `service_role` explicitly, then grant only what the code needs:

```sql
revoke all on table <table_name> from public, anon, authenticated, service_role;
grant <exact privileges> on table <table_name> to service_role;
```

If updates are column-limited, name those columns in the grant and add a migration test that rejects unexpected write columns. Row-level security and table grants are separate controls; both must be correct from the table's first deployment.
