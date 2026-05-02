# DeepIntel

Personalized intelligence agents for SportsBiz. Pulls from public data feeds, synthesizes with Claude, delivers per-person morning briefings + a shared team feed.

> **v0.1 — alpha.** Free data sources only. Built to prove the architecture, not the production scale.

## What it is

DeepIntel is a working prototype of the per-person intelligence platform defined in `DeepIntel_Definition.docx` and `DeepIntel_Live_Spec.docx`. It runs four cooperating layers:

1. **Source agents** — Node modules that fetch from public feeds (Google News RSS, SEC EDGAR, Federal Register, Reddit, PR Newswire RSS) and normalize to a common shape.
2. **Reasoner** — Claude-powered pass that scores severity, generates a recommended action, deduplicates, and tags items per persona.
3. **Storage** — Supabase Postgres for items, profiles, briefings, feedback.
4. **UI** — Next.js app that renders per-persona briefings, the team feed, alerts, and natural-language search. Lifted from the HTML prototype with no UX changes.

## Quick setup (15 minutes end-to-end)

1. **Clone + install**
   ```bash
   cd deepintel-app
   npm install
   ```
2. **Provision Supabase** (free tier is fine)
   - Create a new project at supabase.com.
   - In the SQL editor, run `supabase/migrations/0001_init.sql`.
   - Copy your project URL + anon key + service_role key into `.env.local` (see `.env.example`).
3. **Get an Anthropic API key**
   - console.anthropic.com → API Keys → create.
   - Drop it into `.env.local` as `ANTHROPIC_API_KEY`.
4. **Run locally**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000.
5. **Seed first batch of items**
   ```bash
   curl http://localhost:3000/api/cron/refresh-sources
   ```
   This pulls live news from the free feeds, runs them through Claude, and writes briefings.
6. **Deploy to Vercel**
   - `vercel` (CLI) or push to GitHub + Vercel auto-deploy.
   - Add the env vars from `.env.local` to your Vercel project.
   - Vercel Cron schedule is already in `vercel.json` — runs every 4 hours automatically.
7. **(Optional) Custom domain**
   - In Vercel project → Domains → add `deepintel.yourdomain.com`.

See `SETUP.md` for the verbose walkthrough.

## What's wired in v0.1

- ✅ Multi-persona UI (Steve / Dave / Sarah / Jason) — lifted from the HTML prototype
- ✅ Three live source agents (Google News, SEC EDGAR, Federal Register) — all free
- ✅ Claude-powered reasoner: severity, action, persona-relevance scoring
- ✅ Every-4-hour Vercel Cron that refreshes feeds (with NDJSON streaming + dedup + prompt caching)
- ✅ Supabase storage for items + briefings + profiles
- ✅ Personalized "My Briefing" per persona, shared "Team Feed", "Ask" search

## What's coming in v0.2

- 4 more source agents (Reddit sentiment, PR Newswire, GDELT global news, Hacker News for tech moves)
- Real-time alerts via webhook → Slack DM
- Profile editor UI
- Feedback loop wired (thumbs up/down → Evaluator agent → profile update)
- Goose orchestrator integration (replaces the custom cron with Goose recipes)

## Architecture (one paragraph)

A Vercel Cron triggers `/api/cron/refresh-sources` every hour. That route invokes each source agent in parallel; agents fetch their feed, parse to a normalized item shape, and pass items to the Reasoner. The Reasoner sends each item to Claude with a structured prompt that returns severity, recommended action, persona-relevance, and tags. Items are written to Supabase. The Next.js UI fetches per-persona briefings via `/api/briefing/:userId/today` and the team feed via `/api/feed`. Auth is currently disabled for v0.1 — anyone with the URL can switch personas. Lock down with Supabase Auth before sharing publicly.

## Running Goose alongside this app

We'll wire Goose in v0.2 as the orchestration layer. Until then, Goose can be installed locally for personal use:

```bash
brew install block/tap/goose      # macOS
# or follow https://block.github.io/goose/docs/installation
goose
```

Connect it to this project's Supabase via the Postgres MCP and it can answer questions against the live DeepIntel data store. See `AGENTS.md` for details.

## License

Internal SportsBiz prototype. Not for redistribution outside the company.
