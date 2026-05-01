# AGENTS.md — Goose + this codebase

This project is designed to be picked up by both human engineers and AI coding agents (Claude Code, Cursor, Goose). This file is the briefing.

## Architecture in 30 seconds

- **Frontend**: Next.js 15 App Router + Tailwind. Single component `src/components/DeepIntelApp.tsx` is the whole UI.
- **API**: Next.js route handlers under `src/app/api/`. Five endpoints: briefing, feed, search, feedback, cron.
- **Data**: Supabase Postgres. Schema in `supabase/migrations/0001_init.sql`.
- **AI**: Anthropic Claude Sonnet 4.6 via `@anthropic-ai/sdk`. Wrapped in `src/lib/claude.ts`.
- **Sources**: `src/lib/sources/` — one file per source agent. v0.1 has Google News, SEC EDGAR, Federal Register.
- **Scheduling**: Vercel Cron. See `vercel.json`. Hourly hit to `/api/cron/refresh-sources`.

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

1. Filter to items whose `external_id` is not already in Postgres.
2. Cap to 30 per run (LLM cost control).
3. For each, call Claude with a structured prompt (`src/lib/claude.ts → scoreItem`).
4. Claude returns JSON: `{ ai_summary, ai_action, severity, source_category, persona_relevance, tags }`.
5. Bulk insert into `items`.

The full 6-agent pipeline (Planner → Retriever → Reasoner → Reflector → Finalizer → Evaluator) is deliberately deferred to v0.2. v0.1 collapses everything into a single Claude pass to keep the prototype tight.

## v0.2 roadmap

In rough order:
1. **Reflector** — separate hallucination + dedup pass. Currently inline; should be its own agent.
2. **Evaluator** — wire the feedback loop. Use `feedback` table → update `profiles.source_weights` weekly.
3. **More sources** — Reddit, PR Newswire RSS, GDELT, HackerNews.
4. **Real-time alerts** — webhook to Slack / mobile push when severity = critical.
5. **Auth** — Supabase Auth so each user only sees their persona.
6. **Goose orchestration** — replace the Vercel cron with a Goose recipe that runs the same pipeline but exposes `/run-deepintel-refresh` as a recipe URL.
7. **Semantic search** — pgvector on `ai_summary` for the Ask tab.

## Conventions

- All Postgres writes from API routes go through `getServiceClient()` (service-role key, bypasses RLS).
- Frontend reads through `supabase` (anon key).
- Never log API keys. Don't put real keys in `.env.example`.
- Source agents must dedup within their batch via `external_id`.
- All times in `published_at` and `created_at` are ISO 8601 UTC.

## Common mistakes to avoid

- Don't put `addImage`-style large blobs in Supabase rows. If a source returns rich media, store URL only, fetch lazily.
- Don't skip the dedup check in `reasonAndStore` — Claude billing adds up fast.
- Don't expose `SUPABASE_SERVICE_ROLE_KEY` to client code (anything in `src/components/` or under `"use client"`).

## Repo files for orientation

- `README.md` — quickstart
- `SETUP.md` — verbose setup
- `package.json` — deps + scripts
- `vercel.json` — cron config
- `supabase/migrations/0001_init.sql` — schema
- `src/types/index.ts` — shared types
- `src/lib/supabase.ts` — DB clients
- `src/lib/claude.ts` — Reasoner LLM wrapper
- `src/lib/sources/*.ts` — source agents
- `src/lib/reasoner.ts` — the score-and-store pipeline
- `src/app/page.tsx` + `src/components/DeepIntelApp.tsx` — UI
- `src/app/api/**/route.ts` — API endpoints
