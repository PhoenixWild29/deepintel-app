# AGENTS.md — Goose + this codebase

This project is designed to be picked up by both human engineers and AI coding agents (Claude Code, Cursor, Goose). This file is the briefing.

## Architecture in 30 seconds

- **Frontend**: Next.js 15 App Router + Tailwind v3 (stadium-dark theme — Inter + Bebas Neue, navy/cyan/gold palette in `tailwind.config.ts`). Main components: `DeepIntelApp.tsx` (briefings/feed UI), `RevenueEngine.tsx` (Revenue Engine tab), `StrategyAdmin.tsx` + tab children (admin Strategy.md surface).
- **API**: Next.js route handlers under `src/app/api/`. Endpoints now span auth, briefing, feed, search, feedback, items, deals, admin, revenue-engine, strategy-admin, knowledge-admin, entity-admin, brand/property detail, health, and two crons.
- **Data**: Supabase Postgres. 23 migrations layered from `0001_init.sql` (base schema + 4 seeded personas) through `0023_cron_runs.sql` (cron health telemetry). Run all of them, in order, in any fresh project.
- **AI**: Anthropic Claude Sonnet 4.6 via `@anthropic-ai/sdk` ^0.92. Wrapped in `src/lib/claude.ts` with a deliberately long (>2048 token) cacheable system prompt. Five LLM call types: Implementation generator, Outreach generator, Strategy Oversight Agent (Pass 1 + Pass 2), Strategy Dev Agent, and the legacy item Reasoner.
- **Sources**: `src/lib/sources/` — one file per source agent. v0.1 has **seven**: Google News RSS, SEC EDGAR, Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech Investments.
- **Scheduling + ops**: Vercel Cron. See `vercel.json`. Source refresh every 4 hours (`0 */4 * * *`) to `/api/cron/refresh-sources`; deal-maintenance daily at 09:00 UTC to `/api/cron/deals-maintenance`. The refresh route returns NDJSON streaming with a 10-second heartbeat (Vercel edge timeout workaround). Migration 0023 adds `cron_runs`; `/api/health` reports cron freshness and optional webhook alerts use `ALERT_WEBHOOK_URL`.

## How to add a new source agent

1. Create `src/lib/sources/<name>.ts`. Export an async `fetch<Name>(): Promise<RawItem[]>`.
2. Each `RawItem` needs a stable `external_id` (used for dedup), `source_category`, `headline`, `raw_summary`, `published_at`.
3. Add it to the `SOURCE_AGENTS` array in `src/lib/sources/index.ts`.
4. Done — it'll run on the next cron tick. The Reasoner will score everything it returns.

## How to add a new persona

1. Insert a row into `profiles` (Supabase SQL editor, or use the Supabase Dashboard table editor).
2. Add the persona to the `PERSONAS` array in `src/components/DeepIntelApp.tsx` so the UI shows it.
3. Update the Claude system prompt in `src/lib/claude.ts` so the Reasoner knows what they care about.

## How to use Goose against this app

Once you have Goose installed (`brew install block/tap/goose` or see https://block.github.io/goose/docs/installation):

```bash
goose configure
# pick your LLM provider (Anthropic recommended, same key)
```

Add the Postgres MCP extension so Goose can query the DeepIntel database directly:

```bash
goose extension install postgres-mcp
# configure with your Supabase connection string
```

Now you can ask Goose things like:

```
> What are Steve's top 5 highest-severity items from the last week?
> Summarize this week's competitor moves.
> Find every item that mentions Wells Fargo and is critical or high severity.
```

Goose will translate that to SQL against the `items` table and return results. This is the same pattern as the production reasoning pipeline — just expressed interactively.

## How the Reasoner works (one-pass v0.1)

`src/lib/reasoner.ts → reasonAndStore(rawItems)`:

1. Filter to items whose `external_id` is not already in Postgres. **The dedup query is chunked** (DEDUP_BATCH=20). A single `.in("external_id", [...long URLs])` blows past PostgREST's ~8KB URL cap and silently returns empty data, defeating dedup and burning Claude calls. Don't refactor away the chunking.
2. Cap to MAX_PER_RUN=30 per run (LLM cost control).
3. For each, call Claude with a structured prompt (`src/lib/claude.ts → scoreItem`). Concurrency = 3 (Anthropic rate limit + cost control).
4. Claude returns JSON: `{ ai_summary, ai_actions, severity, source_category, persona_relevance, tags }`. Note: **`ai_actions` is `Partial<Record<PersonaId, string>>`** — a per-persona action map, not a single string. Each item carries different recommended actions for different personas on the same data.
5. **Bulk upsert** into `items` with `onConflict: "external_id", ignoreDuplicates: true`. Defense-in-depth against race conditions between concurrent cron runs (the chunked dedup pre-check already filters most duplicates, but a race could slip one through).

The legacy item Reasoner stays a one-pass design. The Strategic Revenue Engine is the multi-agent pipeline now: Implementation generator → Strategy Oversight Pass 1 → Outreach generator → Strategy Oversight Pass 2 → Reviewer (Acknowledge / Escalate / Regenerate) → approval to `comms_history`. Strategy Dev turns Strategy.md into a versioned, Reviewer-approved artifact. Orders 4-5 add a Knowledge Base corpus/verifier/admin flow and a Brand/Property entity layer with resolver review, public detail pages, portfolio context, and deal-candidate backfill.

### Why the system prompt is so long

The system prompt in `src/lib/claude.ts` is intentionally >2048 tokens — Sonnet 4.6's minimum cacheable prefix length. It packs all the static scoring guidance (anchor sponsor names, competitive landscape, persona descriptions, severity rubric, source category definitions) so each per-item user prompt stays small and only the dynamic fields vary per call. The cached prefix shares across all ~30 calls in a run, dropping per-item cost to fractions of a cent. Don't shorten the system prompt without verifying the token count stays above the cache threshold.

## v0.2 roadmap

Items already shipped in v0.1 (since this file was first written): Reddit + PR Newswire + HackerNews source agents; real Supabase Auth (B4b); RLS hardening across every table (B4a); owner-correction feedback loop (PR-7); pgvector for semantic search on `ai_summary` (migration 0003); Strategic Revenue Engine Orders 1-5; cron run logging and `/api/health` (migration 0023).

Remaining v0.2 work, in rough order:

1. **Real email send** — Gmail API integration. Currently Send writes to `comms_history` + `audit_log` but does not actually email. After Send, an outbound queue + delivery + bounce/reply ingestion + feedback loop into Comms History.
2. **Response / outcome tracking** — wire reply rates and meeting-set rates back into Comms History so the Outreach generator can learn from what worked.
3. **HubSpot CRM integration** — `crm_links` table designed, sync route designed; blocked on workspace access.
4. **Investor-side replication** — mirror pipeline against an investor signal stream. Reg D 506(b)/506(c) gating on the Outreach generator's task block.
5. **User-facing real-time alerts** — Slack / mobile push when severity = critical. Cron failure webhook alerts are already handled by `ALERT_WEBHOOK_URL`.
6. **Auto-suggested Strategy edits from Oversight flag patterns** — when the same capability gap fires repeatedly across drafts, pre-populate the Strategy admin form with the corresponding input change. Today the Ops Team Member writes inputs from scratch each time.
7. **Internal Signals agent** — hooks into AssetROI database for sponsor dwell-time anomaly detection. Strategic moat — needs SportsBiz infra access first.
8. **Goose orchestration** — replace the Vercel cron with a Goose recipe that runs the same pipeline but exposes `/run-deepintel-refresh` as a recipe URL.

## Conventions

- All Postgres writes from API routes go through `getServiceClient()` (service-role key, bypasses RLS).
- Frontend data access goes through auth-gated API routes; those routes use `getServiceClient()` for service-role reads/writes where RLS bypass is required. Client code may use Supabase anon only for auth/session helpers.
- Never log API keys. Don't put real keys in `.env.example`.
- Source agents must dedup within their batch via `external_id`.
- All times in `published_at` and `created_at` are ISO 8601 UTC.

## Common mistakes to avoid

- Don't put `addImage`-style large blobs in Supabase rows. If a source returns rich media, store URL only, fetch lazily.
- Don't skip the dedup check in `reasonAndStore` — Claude billing adds up fast.
- Don't refactor the dedup query out of the chunked loop — long URLs blow past PostgREST's URL cap.
- Don't expose `SUPABASE_SERVICE_ROLE_KEY` to client code (anything in `src/components/` or under `"use client"`).
- Don't refactor the cron route from NDJSON streaming to a single JSON response — Vercel's edge proxy will kill the connection at ~60 seconds.
- Don't shorten the Claude system prompt below the cache threshold — per-item cost goes up ~5x.
- Don't replace `ai_actions: Partial<Record<PersonaId, string>>` with a single string — the per-persona attribution UX depends on it.

## Repo files for orientation

- `README.md` — quickstart
- `SETUP.md` — verbose setup
- `package.json` — deps + scripts
- `vercel.json` — cron config (2 crons)
- `supabase/migrations/` — 23 migrations, run in order from `0001_init.sql` through `0023_cron_runs.sql`
- `Strategic_Revenue_Engine/` — the full doc set for the Revenue Engine (Plan, Whats_Live, Demo_Walkthrough, Architecture_Flow, Overview_for_Steve_v2, Deferred_Items, Spec_Order_1/2/3/4/5)
- `src/types/index.ts` — shared types
- `src/lib/supabase.ts` — DB clients
- `src/lib/auth.ts` — Supabase Auth helpers
- `src/middleware.ts` — auth gate for non-public routes
- `src/lib/claude.ts` — LLM wrapper + cached system prompt
- `src/lib/sources/*.ts` — 7 source agents
- `src/lib/reasoner.ts` — the legacy item score-and-store pipeline
- `src/lib/strategy-*.ts` — Strategy Dev Agent + versions store + roles + DB-first reader
- `src/lib/comms-history.ts` — CH-1 reader
- `src/lib/oversight-*.ts` — Strategy Oversight Agent + flag store + regenerate
- `src/app/page.tsx` + `src/components/DeepIntelApp.tsx` — briefings/feed UI
- `src/components/RevenueEngine.tsx` — Revenue Engine tab
- `src/app/strategy-admin/page.tsx` + `src/components/StrategyAdmin*.tsx` — admin Strategy.md surface
- `src/app/api/**/route.ts` — API endpoints (30 route files)
