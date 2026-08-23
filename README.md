# DeepIntel

Personalized intelligence agents for SportsBiz. Pulls from public data feeds, synthesizes with Claude, delivers per-person morning briefings + a shared team feed + a full Strategic Revenue Engine for client + investor outreach.

> **v0.1 — live.** Free data sources only. Strategic Revenue Engine Orders 1-5 shipped (Comms History, Strategy Oversight, Strategy Dev, Knowledge Base, Brand/Property Entity Layer), with cron run logging and `/api/health` monitoring. Real email send + investor-side replication are v0.2.

## What it is

DeepIntel is the live per-person intelligence platform defined in `DeepIntel_Definition.docx` and `DeepIntel_Live_Spec.docx`, with the Strategic Revenue Engine extension on top. The app runs five cooperating layers:

1. **Source agents** — Seven Node modules that fetch from public feeds (Google News RSS, SEC EDGAR, Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech Investments) and normalize to a common shape.
2. **Reasoner** — Claude-powered pass that scores severity, generates a recommended action, deduplicates, and tags items per persona.
3. **Storage** — Supabase Postgres for items, profiles, briefings, feedback, deal lifecycle, comms history, oversight flags, regenerated artifacts, and versioned Strategy.md.
4. **Revenue Engine + ops layers** — Per-prospect Implementation.md → Outreach.mds generator with capability grounding, separate-LLM oversight pass, High-flag approval gate, Reviewer Acknowledge / Escalate / Regenerate, Strategy.md admin, Knowledge Base corpus, Brand/Property entity layer, and cron health telemetry.
5. **UI** — Next.js app that renders per-persona briefings, the team feed, natural-language search, the Revenue Engine page, and the Strategy admin page.

## Quick setup (15 minutes end-to-end)

1. **Clone + install**
   ```bash
   cd deepintel-app
   npm install
   ```
2. **Provision Supabase** (free tier is fine)
   - Create a new project at supabase.com.
   - In the SQL editor, run every migration in `supabase/migrations/` in order from `0001_init.sql` through the highest-numbered file present. The app will not function with only `0001` — Revenue Engine, Strategy versioning, Deal Ops, RLS, Knowledge Base, Brand/Property entities, and cron health all require the later migrations.
   - Copy your project URL + anon key + service_role key into `.env.local` (see `.env.example`).
3. **Seed Supabase Auth users**
   ```bash
   node scripts/seed-auth-users.mjs
   ```
   This idempotently creates the demo auth users and links them to `profiles.auth_user_id`; use the script as the source of truth for seeded login details.
4. **Configure AI + ops keys**
   - console.anthropic.com → API Keys → create.
   - Fill the required and optional env vars in `.env.local`:

     | Env var | Required? | Purpose |
     | --- | --- | --- |
     | `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL. |
     | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase browser/session key for auth helpers. |
     | `SUPABASE_SERVICE_ROLE_KEY` | Yes | Server-only API route access; never expose to client code. |
     | `ANTHROPIC_API_KEY` | Yes | Claude calls for reasoning and generation. |
     | `CRON_SECRET` | Yes | Bearer token for cron/admin routes and detailed health output. |
     | `GOOGLE_NEWS_RSS_ENABLED` | Optional | Defaults off because `/rss/search` is disallowed by Google News robots. Set to `1` only after compliant access is established. |
     | `OPENAI_API_KEY` | Optional | Embeddings for semantic search; search falls back when omitted. |
     | `ALERT_WEBHOOK_URL` | Optional | Slack/Discord-compatible cron failure alerts. |
     | `ANTHROPIC_MODEL` | Optional | Override for the default Claude model. |
5. **Run locally**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000.
6. **Seed first batch of items**
   ```bash
   curl http://localhost:3000/api/cron/refresh-sources
   ```
   This pulls live news from the free feeds, runs them through Claude, and writes briefings.
7. **Deploy to Vercel**
   - `vercel` (CLI) or push to GitHub + Vercel auto-deploy.
   - Add the env vars from `.env.local` to your Vercel project.
   - Vercel Cron schedule is already in `vercel.json` — runs every 4 hours automatically.
8. **(Optional) Custom domain**
   - In Vercel project → Domains → add `deepintel.yourdomain.com`.
9. **(Recommended) Cron monitoring**
   - Migration `0023_cron_runs.sql` logs every cron run.
   - `GET /api/health` reports per-cron freshness. It returns **200 only when
     every cron is healthy** and **503** when any is failing or stale (a run
     counts as healthy only when `ok` *and* `errors == 0`). Point an external
     uptime monitor (UptimeRobot, cron-job.org, Vercel's cron monitoring) at
     it — this is what catches a *total* cron outage, since the app can't
     detect its own non-execution.
   - Add a `Bearer $CRON_SECRET` header to `/api/health` to also get the last
     error and run summary; without it the payload is minimal/public.
   - Set `ALERT_WEBHOOK_URL` (Slack/Discord-compatible) to get a push on any
     failed or errored run. Optional — health reporting works without it.

See `SETUP.md` for the verbose walkthrough.

## What's wired in v0.1

- ✅ Multi-persona UI (Steve / Dave / Sarah / Jason / Ryan / Michael) backed by real Supabase Auth
- ✅ Public source agents for SEC EDGAR, Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech Investments, and other direct feeds
- ⏸️ Google News RSS lanes retained but disabled by default for robots compliance; `/api/health` exposes their state
- ✅ Claude-powered reasoner: severity, action, persona-relevance scoring
- ✅ Two Vercel Crons: source refresh every 4 hours, deal-maintenance daily at 09:00 UTC
- ✅ Supabase storage for items + briefings + profiles + accounts + deals + comms history + oversight flags + regenerated artifacts + strategy versions
- ✅ Personalized "My Briefing" per persona, shared "Team Feed", "Ask" search
- ✅ Deal Ops: deal lifecycle, maintenance dashboard, owner-override loop
- ✅ **Strategic Revenue Engine — Orders 1-5 live:**
  - Per-prospect Implementation.md + Outreach.mds generation with capability grounding
  - Comms History layer (every approved Outreach persisted + fed back into future generations)
  - Strategy Oversight Agent (separate-LLM review of every generation, High-flag approval block, Acknowledge / Escalate / Regenerate with archive)
  - Strategy Dev Agent + `/strategy-admin` admin surface (versioned Reviewer-approved Strategy.md with version history + diff view)
  - Knowledge Base layer + admin ingest/promote/acknowledge flows
  - Brand/Property entity layer, resolver review queue, public entity detail pages, and deal-candidate backfill
- ✅ Operational health layer: `cron_runs`, `/api/health`, and optional `ALERT_WEBHOOK_URL` failure alerts

## What's coming in v0.2

- Real email send via Gmail API (currently Send writes to `comms_history` + `audit_log` but does not actually email)
- Response / outcome tracking that feeds reply rates and meeting-set rates back into Comms History
- HubSpot CRM integration (blocked on workspace access)
- Investor-side replication of the engine (different ICP, different signals, Reg D-compliant outreach)
- User-facing real-time alerts via Slack / mobile push for critical business signals
- Goose orchestrator integration (replaces the custom cron with Goose recipes)

## Architecture (one paragraph)

A Vercel Cron triggers `/api/cron/refresh-sources` every 4 hours; a second daily cron at 09:00 UTC runs `/api/cron/deals-maintenance`. The refresh route invokes seven source agents in parallel; each agent fetches its feed, parses to a normalized item shape, and passes items to the Reasoner. The Reasoner sends each item to Claude with a structured prompt that returns severity, recommended action, persona-relevance, and tags. Items are written to Supabase. On top of that base layer sits the Strategic Revenue Engine: an admin picks a prospect, the engine generates Implementation.md + Outreach.mds drafts grounded in the currently-approved Strategy.md and Knowledge Base, a separate Strategy Oversight Agent grades the output, Brand/Property context resolves entity relationships, a Reviewer resolves any flags, and the approved Outreach is persisted to `comms_history`. The canonical Strategy.md itself is versioned in `strategy_versions`; admins edit structured capability inputs, the Strategy Dev Agent synthesizes a draft, and a Reviewer approves via an atomic Postgres transaction. Auth is real Supabase Auth with per-route role gates, and `cron_runs` + `/api/health` expose operational freshness.

## Working conventions

Multiple agents build in this repo in parallel. Before opening a pull request, read `docs/MULTI_AGENT_CONVENTIONS.md` — it covers migration number allocation, shared files, the shared scoring budget, and the rule that merged code is not the same as an applied migration. Day-to-day dev conventions are in `CONTRIBUTING.md`, and agent-specific context is in `AGENTS.md`.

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
