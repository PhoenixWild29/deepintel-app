# Claude Code Prompt Playbook

Copy-paste prompts for Claude Code in VS Code (or any Claude-Code-compatible editor) to do common tasks against this repo. Each prompt is scoped so Claude Code can do the whole task without follow-up questions.

**How to use:** open this repo in VS Code, open the Claude Code panel, paste the prompt block (between the `---` lines), hit enter. Claude Code will read `CLAUDE.md` automatically as ambient context.

> **Status note (May 13, 2026 — main `81184fe`):** Of the Phase B prompts below, **B1 (PR Newswire), B2 (HackerNews), B4 (Supabase Auth), and B5 (pgvector)** all shipped. B3 (Slack alerts) is still pending workspace access. B6 (Goose orchestrator) is still v0.2. A new Phase D section near the end of this file covers the prompt patterns used for the Strategic Revenue Engine work (Orders 1–3 — Comms History, Strategy Oversight Agent, Strategy Dev Agent) that landed after the original Phase B was written.

> **Addendum (July 7, 2026 — main `2d8fdca`):** Strategic Revenue Engine Orders 4-5, migration `0023_cron_runs.sql`, and `/api/health` have shipped. Older prompt examples are retained as history; when they conflict with current reality, follow `CLAUDE.md`, `CONTRIBUTING.md`, and the latest sprint prompt.

---

## Phase A — Initial setup (do these once)

### A1. Initialize git and push to GitHub

> Use this immediately after cloning or creating the repo locally. Replaces the broken half-initialized `.git/` left behind by the original Cowork sandbox attempt.

```
I need to initialize this repo, commit everything, and push to GitHub.

The remote is https://github.com/PhoenixWild29/deepintel-app (private repo, owned by PhoenixWild29).

Steps:
1. If a `.git` folder exists, remove it completely.
2. `git init -b main`
3. Configure git user: name "Samuel Shamber", email "sshamber01@gmail.com"
4. `git add .`
5. Show me `git status --short` and confirm there are no node_modules, .env.local, or .next files staged. If any of those appear, stop and report — the .gitignore needs fixing.
6. Make the first commit with this exact message body:

feat: initial DeepIntel v0.1 scaffold

- Next.js 15 App Router + Tailwind UI (4 personas, briefing/feed/search)
- 4 free public source agents: Google News, SEC EDGAR, Federal Register, Reddit
- Claude Sonnet 4.6 Reasoner with severity scoring + recommended actions
- Supabase schema + 4 seeded personas
- Hourly Vercel Cron pre-configured
- Conventions: CONTRIBUTING.md, PR template, Dependabot, proprietary LICENSE

7. `git remote add origin https://github.com/PhoenixWild29/deepintel-app.git`
8. `git push -u origin main`

If push fails because of GitHub secret-scanning hitting placeholder strings (e.g. "sk-ant-" in .env.example), tell me the exact strings flagged so I can decide whether to bypass or rewrite them.
```

### A2. Install deps + run locally

> Run after A1. Spins up the dev server and walks me through the manual Supabase + Anthropic setup.

```
Set up DeepIntel for local dev:

1. Run `npm install` and report any vulnerabilities.
2. Copy `.env.example` to `.env.local`. DO NOT fill in real values — print the env file structure and ask me to paste real values one at a time. Required:
   - NEXT_PUBLIC_SUPABASE_URL
   - NEXT_PUBLIC_SUPABASE_ANON_KEY
   - SUPABASE_SERVICE_ROLE_KEY
   - ANTHROPIC_API_KEY
   - CRON_SECRET (suggest a random 32-char string)
3. Once .env.local is filled, run `npm run type-check` and `npm run lint` and fix anything broken.
4. Print the manual steps I need to do in the Supabase dashboard (create project, run every migration from `0001_init.sql` through `0023_cron_runs.sql` in order, then run `node scripts/seed-auth-users.mjs`) — do NOT try to do these for me.
5. Run `npm run dev` in a background terminal so I can keep the chat open. Tell me when localhost:3000 is up.
6. After I confirm Supabase is provisioned, give me the curl command to manually trigger the cron and seed the first batch:
   curl http://localhost:3000/api/cron/refresh-sources -H "Authorization: Bearer $CRON_SECRET"
7. Wait for me to run it, then check the Supabase `items` table count and report.
```

### A3. Deploy to Vercel

> Run after A2 works locally.

```
Deploy this app to Vercel.

1. If `vercel` CLI isn't installed, install it: `npm install -g vercel`.
2. Run `vercel login` if I'm not authed.
3. Run `vercel link` to associate this directory with a Vercel project. Use the GitHub repo at https://github.com/PhoenixWild29/deepintel-app.
4. Print the env vars I need to set in the Vercel project (read them from `.env.local`) and tell me to paste them at vercel.com/[my-project]/settings/environment-variables. Do NOT print real values to the terminal.
5. After I confirm env vars are set, run `vercel --prod` to deploy.
6. Once deployed, manually trigger the production cron:
   curl https://[deployment-url]/api/cron/refresh-sources -H "Authorization: Bearer $CRON_SECRET"
7. Tell me the production URL + the Vercel dashboard URL for monitoring.
```

### A4. (Optional) Add custom domain

```
Add a custom domain to the Vercel deployment.

I want the production URL to be deepintel.[my-domain].com (I'll tell you the domain when you ask).

1. Ask me what domain to use.
2. In the Vercel project, run `vercel domains add deepintel.[domain]`.
3. Print the CNAME record I need to add at my DNS provider, with exact host + value.
4. Wait for me to confirm DNS is propagated (use `dig deepintel.[domain]` to verify).
5. Once verified, confirm the domain is live with HTTPS.
```

---

## Phase B — v0.2 feature work

> Each prompt creates a feature branch, makes the change, opens a PR. Run them one at a time, merge when green.

### B1. Add PR Newswire RSS source agent — ✅ SHIPPED

```
Add a new source agent for PR Newswire releases.

Branch: feat/pr-newswire-source

Implement following the same pattern as `src/lib/sources/reddit.ts`:
- Create `src/lib/sources/pr-newswire.ts`
- Export `async fetchPrNewswire(): Promise<RawItem[]>`
- Use these RSS feeds (free, no API key):
  - https://www.prnewswire.com/rss/news-releases-list.rss (general)
  - https://www.prnewswire.com/rss/sports/sports-list.rss (sports specifically)
- Parse with the same fast-xml-parser pattern.
- Tag each item with `source_category: "deals"` if it matches sponsorship keywords, otherwise `"news"`.
  Match keywords: ["sponsor", "partnership", "endorsement", "extends", "renews", "naming rights", "official partner"].
- Cap each feed at 15 items per fetch.
- Dedup by external_id within the batch using `prn:[guid]` format.
- Register the new source in `src/lib/sources/index.ts`.

Test:
- Run `npm run type-check`
- Run `npm run dev`, manually trigger the cron, confirm new pr_newswire items show up in Supabase.

PR: open with the standard template, type=feat, screenshot of new items in the Team Feed, low risk.
```

### B2. Add HackerNews source agent (for tech moves) — ✅ SHIPPED

```
Add a HackerNews source agent. Useful for surfacing AI/agent ecosystem signals (Goose, Anthropic, OpenAI, Cursor, etc.) that matter to Jason.

Branch: feat/hackernews-source

- Create `src/lib/sources/hackernews.ts`
- Use the public HN Algolia API: https://hn.algolia.com/api/v1/search_by_date?query=[topic]&tags=story&hitsPerPage=15
- Topics to query: "Anthropic", "Claude", "Cursor", "Goose", "MCP", "agent framework", "TwelveLabs"
- Tag with `source_category: "competitor"` for any of those topic strings, otherwise `"news"`
- external_id format: `hn:[objectID]`
- Register in `src/lib/sources/index.ts`

Same test + PR pattern as B1.
```

### B3. Real-time Slack alert on critical severity — ⏸ DEFERRED (blocked on SportsBiz Slack workspace access)

```
Wire real-time Slack alerts: any item the Reasoner scores as `critical` should push a Slack message immediately.

Branch: feat/slack-critical-alerts

Plan:
1. Add a SLACK_WEBHOOK_URL env var to `.env.example` (with comment explaining how to get one — Slack workspace → Apps → Incoming Webhooks).
2. In `src/lib/reasoner.ts`, after a critical item is inserted, post to the webhook with a structured message:
   - Bold headline
   - Severity dot
   - Source category badge
   - One-line ai_summary
   - Recommended action
   - Link to the item URL
   - Mentions: @here for now (we'll add per-persona DM routing in v0.3)
3. Add a `notifications` field to the `audit_log` insert so we can track what was sent.
4. Update the README "What's wired in v0.1" section to mark Slack alerts as v0.2.

Test:
- Set SLACK_WEBHOOK_URL in .env.local pointing at a #test channel.
- Manually trigger cron with a known-critical item (you can temp-modify a test item to have severity=critical to trigger).
- Confirm the Slack message arrives.

PR: type=feat, screenshot of the Slack alert format, medium risk (touches the core reasoner).
```

### B4. Supabase Auth so each user only sees their persona — ✅ SHIPPED (B4a RLS + B4b real Auth)

```
Add Supabase Auth. Currently the persona switcher is open — anyone with the URL can flip to anyone. Time to lock it down.

Branch: feat/supabase-auth

Plan:
1. Enable email-magic-link auth in the Supabase dashboard. Document this manual step in SETUP.md.
2. Add a `user_id` foreign key to `profiles` linking to `auth.users.id`. Migration file: `supabase/migrations/0002_auth.sql`.
3. Update `src/lib/supabase.ts` to expose a browser client with auth helpers.
4. Add `src/app/login/page.tsx` — magic-link entry form.
5. Add middleware `src/middleware.ts` that requires auth on all routes except `/login`, `/auth/callback`, `/api/webhooks/*`.
6. Update `DeepIntelApp.tsx`:
   - Hide the persona switcher.
   - Look up the current user's persona from their auth.user.id → profiles.user_id mapping.
   - Show only their briefing.
7. Keep the Team Feed visible to all authed users (it's shared by design).
8. Update API routes to check auth and pull user_id from session, not from URL params, for `/api/briefing` and `/api/feedback`.

Test:
- Sign in with magic link as one user.
- Confirm Briefing tab shows only that persona's items.
- Confirm Team Feed is still visible.
- Sign out → redirected to /login.

PR: type=feat, screenshots of login page + locked dashboard, HIGH risk (auth change). Reviewer should check for IDOR vulnerabilities.
```

### B5. Semantic search via pgvector — ✅ SHIPPED (migration 0003)

```
Replace the keyword-only search with semantic search using pgvector and Anthropic embeddings.

Branch: feat/pgvector-search

Plan:
1. Migration `0003_pgvector.sql`:
   - Enable pgvector extension.
   - Add `embedding vector(1024)` column to items.
   - Create an HNSW index for cosine distance.
2. Add `src/lib/embeddings.ts` wrapping Voyage-3 (Anthropic's recommended embedding partner) or fall back to text-embedding-3-large via OpenAI if no Voyage key. Document the choice in CLAUDE.md.
3. After Reasoner scores an item, generate the embedding from `headline + ai_summary` and write to the embedding column.
4. Update `src/app/api/search/route.ts`:
   - Embed the query.
   - Run `<=>` cosine similarity search on items, top 20.
5. Backfill embeddings for existing items via a one-shot script `scripts/backfill-embeddings.ts`.

Test:
- Run backfill script.
- Search "competitor moves in sports tech" — should return relevant items even without keyword match.

PR: type=feat, includes the migration, medium-high risk.
```

### B6. Wire Goose orchestrator (replace Vercel Cron with Goose recipe) — ⏸ DEFERRED (still v0.2)

```
Replace the Vercel Cron-driven refresh with a Goose recipe. The same pipeline runs, but as a Goose extension that can also be invoked interactively from the CLI.

Branch: feat/goose-orchestrator

Plan:
1. Add `recipes/refresh-deepintel.yaml` — Goose recipe that:
   - Calls our existing `/api/cron/refresh-sources` endpoint.
   - Tracks success/failure.
   - Posts a summary to a #ai-deepintel Slack channel.
2. Document in AGENTS.md how to run the recipe locally and on a schedule.
3. Keep the Vercel Cron as a backup but reduce frequency to every 6 hours (Goose handles the hourly trigger).
4. Add a `scripts/install-goose-mcp.md` walkthrough for connecting Goose to the Supabase Postgres MCP so devs can query the items table directly.

Test:
- Install Goose locally.
- Run `goose recipe run refresh-deepintel`.
- Confirm new items appear.
- Ask Goose: "What were the highest-severity items this week?" and confirm it answers from Supabase via MCP.

PR: type=feat, includes recipe YAML + setup docs, medium risk.
```

---

## Phase C — Operational prompts (use anytime)

### C1. Tune Google News queries based on what's showing up

```
Look at the last 200 items from the google_news source in Supabase. Identify queries that are producing low-quality items (off-topic, duplicate-heavy, or junk).

Then propose updated queries for `src/lib/sources/google-news.ts`. For each suggestion:
- Show me the current query and why it's underperforming.
- Show the proposed replacement.
- Wait for my approval before editing.

Don't push directly. Open as branch chore/tune-google-news-queries.
```

### C2. Add a new persona

```
Add a new persona to DeepIntel.

Ask me: name, role, watchlist (entities they care about), severity threshold, source weights.

Then:
1. INSERT into profiles via a new migration `supabase/migrations/00NN_add_[name]_persona.sql`.
2. Add the persona to the PERSONAS array in `src/components/DeepIntelApp.tsx`.
3. Update the SYSTEM_PROMPT in `src/lib/claude.ts` to include this persona's interests so the Reasoner scores items for them.

Branch: feat/add-[persona-id]-persona. Standard PR.
```

### C3. Investigate why an item is or isn't showing up

```
I expected to see [headline / topic] in [persona]'s briefing today, but it's missing. Or the opposite — something showed up that shouldn't have.

Investigate:
1. Search the items table for the headline.
2. If found, show me: severity, source_category, persona_relevance, fetched_at, reasoned_at, the ai_summary, and the ai_action.
3. Tell me whether the issue is at the source layer (item never fetched), reasoner layer (mis-scored), or briefing layer (filter dropped it).
4. Don't change anything yet — just diagnose. I'll tell you what to fix.
```

### C4. Bump dependencies safely

```
Run `npm outdated`. For each package that's behind:
- Tell me current vs latest.
- Flag any major-version bumps as risky.
- For minor/patch bumps, bundle them into a chore/dep-bumps branch.
- For major bumps, open a separate branch per package so we can roll back individually.

Do NOT bump Next.js, React, or @anthropic-ai/sdk without my explicit approval — those are high-blast-radius.
```

---

## Phase D — Strategic Revenue Engine extension (Orders 1–3, all shipped)

> The Revenue Engine work added between mid-May and May 13, 2026, was driven by spec docs in `Strategic_Revenue_Engine/`. The standing prompt pattern for this kind of work — and the pattern that ought to be reused for v0.2 extensions — is below.

### D1. Pattern: implementing a sub-PR of a multi-Order extension

```
Implement <sub-PR id, e.g. "SD-2"> per Strategic_Revenue_Engine/Spec_Order_<N>_<Name>.md.

Constraints (apply to every sub-PR in the Revenue Engine):
- One sub-PR = one merge unit. Schema, route, UI, and tests for the sub-PR ship together; later sub-PRs are separate branches.
- All schema goes through a numbered migration file in supabase/migrations/. Migration is idempotent (drop if exists; create if not exists).
- Every new table is RLS service-role-only.
- Every new route is auth-gated via getSessionPersona() + the per-feature role helper (e.g. isStrategyAdmin, isStrategyReviewer).
- Every new agent has its §3 verbatim system prompt locked from the spec — do not paraphrase. The verbatim block + an additive task-scoping block + the cached SystemPrompt is the three-block pattern.
- Every audit row is metadata only (no raw generated content); content goes to its purpose-built table (comms_history, regenerated_artifacts, strategy_versions, etc.).
- Send the diff to Codex Cloud for plan-only review before merge. Apply any tighteners as a follow-up commit on the same branch.

Smoke test pattern after merge: seed Supabase Auth users with `node scripts/seed-auth-users.mjs`, use the seeded personas from that script for `/api/auth/login`, then replay against the new auth-gated route with a cookie jar. Migration SQL is handed off inline in chat in a fenced ```sql block — never as a "go read this file" pointer.
```

### D2. Pattern: refreshing the SRE doc set after a sub-PR merges

```
The post-Order doc refresh covers these six docs every time a sub-PR ships:

- Strategic_Revenue_Engine_Whats_Live.md — direct production status
- Strategic_Revenue_Engine_Demo_Walkthrough.md — screenshare script
- Strategic_Revenue_Engine_Overview_for_Steve_v2.md — stakeholder narrative
- Strategic_Revenue_Engine_Architecture_Flow.md — ASCII diagrams + table registry
- Strategic_Revenue_Engine_Plan.md + Strategic_Revenue_Engine_Deferred_Items.md — historical launch plan; gets a header note pointing at Whats_Live

Pipeline:
1. Edit the .md file.
2. Regenerate the .docx via `pandoc <name>.md -o <name>.docx --standalone`.
3. Regenerate the .pdf via pandoc → HTML (with the shared CSS inline) → Edge headless `--print-to-pdf=...`. The Word COM headless path hangs on this machine — don't retry it.
4. Validate that the PDF page count and size are non-trivial (real PDFs are 130-240 KB and 5-14 pages for this doc set; a uniform 60 KB blank result means Edge resolved file:///tmp/ to C:\tmp\ instead of %TEMP% — pass the real Windows temp path).

The same pipeline applies to the docs/ folder when those need to be brought in line with a sub-PR.
```

---

## Conventions Claude Code should follow without being asked

- Always read `CLAUDE.md` first when entering this repo.
- Always check `git status` before starting and after finishing a task.
- Always run `npm run type-check` before declaring a task complete.
- Always show the diff before committing.
- Never push to `main` directly — always feature branch + PR.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to client code.
- Never log API keys.
- When unsure, ask.
