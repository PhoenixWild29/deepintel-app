# DeepIntel

Personalized intelligence agents for SportsBiz. Pulls from public data feeds, synthesizes with Claude, delivers per-person morning briefings + a shared team feed + a full Strategic Revenue Engine for client + investor outreach.

> **v0.1 — live.** Free data sources only. All three Orders of the Strategic Revenue Engine shipped (Comms History, Strategy Oversight, Strategy Dev). Real email send + investor-side replication are v0.2.

## What it is

DeepIntel is the live per-person intelligence platform defined in `DeepIntel_Definition.docx` and `DeepIntel_Live_Spec.docx`, with the Strategic Revenue Engine extension on top. The app runs five cooperating layers:

1. **Source agents** — Seven Node modules that fetch from public feeds (Google News RSS, SEC EDGAR, Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech Investments) and normalize to a common shape.
2. **Reasoner** — Claude-powered pass that scores severity, generates a recommended action, deduplicates, and tags items per persona.
3. **Storage** — Supabase Postgres for items, profiles, briefings, feedback, deal lifecycle, comms history, oversight flags, regenerated artifacts, and versioned Strategy.md.
4. **Revenue Engine** — Per-prospect Implementation.md → Outreach.mds generator with capability grounding, separate-LLM oversight pass, High-flag approval gate, Reviewer Acknowledge / Escalate / Regenerate, and a Strategy.md admin surface with version history + Reviewer approval + diff view.
5. **UI** — Next.js app that renders per-persona briefings, the team feed, natural-language search, the Revenue Engine page, and the Strategy admin page.

## Quick setup (15 minutes end-to-end)

1. **Clone + install**
   ```bash
   cd deepintel-app
   npm install
   ```
2. **Provision Supabase** (free tier is fine)
   - Create a new project at supabase.com.
   - In the SQL editor, run every migration in `supabase/migrations/` in order from `0001_init.sql` through `0016_approve_strategy_version.sql`. The app will not function with only `0001` — Revenue Engine, Strategy versioning, Deal Ops, RLS, and oversight all require the later migrations.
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
8. **(Recommended) Cron monitoring**
   - Run migration `0023_cron_runs.sql` so each cron run is logged.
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

- ✅ Multi-persona UI (Steve / Dave / Sarah / Jason) backed by real Supabase Auth
- ✅ Seven live source agents (Google News, SEC EDGAR, Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech Investments) — all free
- ✅ Claude-powered reasoner: severity, action, persona-relevance scoring
- ✅ Two Vercel Crons: source refresh every 4 hours, deal-maintenance daily at 09:00 UTC
- ✅ Supabase storage for items + briefings + profiles + accounts + deals + comms history + oversight flags + regenerated artifacts + strategy versions
- ✅ Personalized "My Briefing" per persona, shared "Team Feed", "Ask" search
- ✅ Deal Ops: deal lifecycle, maintenance dashboard, owner-override loop
- ✅ **Strategic Revenue Engine — all three Orders live:**
  - Per-prospect Implementation.md + Outreach.mds generation with capability grounding
  - Comms History layer (every approved Outreach persisted + fed back into future generations)
  - Strategy Oversight Agent (separate-LLM review of every generation, High-flag approval block, Acknowledge / Escalate / Regenerate with archive)
  - Strategy Dev Agent + `/strategy-admin` admin surface (versioned Reviewer-approved Strategy.md with version history + diff view)

## What's coming in v0.2

- Real email send via Gmail API (currently Send writes to `comms_history` + `audit_log` but does not actually email)
- Response / outcome tracking that feeds reply rates and meeting-set rates back into Comms History
- HubSpot CRM integration (blocked on workspace access)
- Investor-side replication of the engine (different ICP, different signals, Reg D-compliant outreach)
- Real-time alerts via webhook → Slack DM
- Goose orchestrator integration (replaces the custom cron with Goose recipes)

## Architecture (one paragraph)

A Vercel Cron triggers `/api/cron/refresh-sources` every 4 hours; a second daily cron at 09:00 UTC runs `/api/cron/deals-maintenance`. The refresh route invokes seven source agents in parallel; each agent fetches its feed, parses to a normalized item shape, and passes items to the Reasoner. The Reasoner sends each item to Claude with a structured prompt that returns severity, recommended action, persona-relevance, and tags. Items are written to Supabase. On top of that base layer sits the Strategic Revenue Engine: an admin picks a prospect, the engine generates Implementation.md + Outreach.mds drafts grounded in the currently-approved Strategy.md, a separate Strategy Oversight Agent grades the output, a Reviewer resolves any flags, and the approved Outreach is persisted to `comms_history`. The canonical Strategy.md itself is now versioned in `strategy_versions` — admins edit seven structured capability inputs, the Strategy Dev Agent synthesizes a draft, a Reviewer (Steve / Dave) approves via an atomic Postgres transaction. Auth is real Supabase Auth with per-route role gates.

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
