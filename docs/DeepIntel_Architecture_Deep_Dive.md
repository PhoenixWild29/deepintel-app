**ARCHITECTURE DEEP DIVE**

**DeepIntel --- How It Works**

*The complete architecture, software stack, and AI agent design behind
the live DeepIntel app. v0.1, May 2026. **Post-build refresh May 13,
2026 --- main `81184fe`.***

> **Status note (May 13, 2026):** The base briefings + team-feed
> architecture described in this document is live and accurate. Since
> this doc was first written, the app also added (a) real Supabase
> Auth (B4b shipped --- replaces the "coming v0.2" mention below);
> (b) Deal Ops with maintenance dashboard and a daily 09:00 UTC cron;
> and (c) the full Strategic Revenue Engine (Orders 1--3 live: Comms
> History layer, Strategy Oversight Agent, Strategy Dev Agent with
> versioned Reviewer-approved Strategy.md). The Revenue Engine is a
> separate layer stacked on top of what's described here --- see
> `Strategic_Revenue_Engine/Strategic_Revenue_Engine_Whats_Live.md`
> for that surface. The Reflector + Evaluator agents originally
> framed below as "planned for v0.2" were structurally superseded by
> the Strategy Oversight Agent (separate-LLM review-time guard with
> Acknowledge / Escalate / Regenerate workflow) --- different shape
> than originally planned, same purpose.

**1. Executive Summary**

DeepIntel is a personalized intelligence app for SportsBiz. It pulls
real news from public data feeds, scores it with Claude Sonnet 4.6 for
severity and per-persona relevance, stores it in a Postgres database,
and renders per-person morning briefings + a shared team feed in a
Next.js web app deployed on Vercel.

The architecture follows the Block Goose + MCP + Recipes pattern adapted
for sports-marketing intelligence. The current v0.1 ships against seven
free public source agents, costs \~\$15-25/month to operate, and is a
direct on-ramp to v0.2 (paid sources, real-time alerts, Goose
orchestrator integration, Supabase Auth).

Built by a two-agent loop: Claude Code as the build agent + Codex as the
review agent --- the same pattern that took the CompoundIQ project\'s QA
false-positive rate from 28% to 0%. Every non-trivial change goes
through both agents before merging to main.

> *\"Different models have different blind spots. Builders have 'I just
> did this so I think it\'s right\' bias. Reviewers don\'t.\"*

**2. The 30-Second Picture**

Five layers, top to bottom:

  ------------------------------------------------------------------
  **Layer**        **What it does**
  ---------------- -------------------------------------------------
  **UI (Next.js +  Renders per-persona briefings, team feed, and
  Tailwind)**      search. Single React component, four persona
                   switcher, real fetch on view change.

  **API (Next.js   ~30 endpoints across briefing, feed, search,
  Route            feedback, items, deals, admin, revenue-engine,
  Handlers)**      strategy-admin, and two crons. Serverless on
                   Vercel. Real Supabase Auth (B4b shipped May 2026).

  **Reasoner       Single-pass scoring: severity, source category,
  (Claude Sonnet   persona-relevance, per-persona recommended
  4.6)**           actions, tags. Deliberately uses a \>2048-token
                   cached system prompt for sub-cent per-item cost.

  **Source agents  Google News RSS, SEC EDGAR, Federal Register,
  (4 free feeds)** Reddit. Run in parallel via Promise.allSettled.
                   Each returns a normalized RawItem array.

  **Storage        Six tables. Items deduplicated by external_id.
  (Supabase        Indexes on published_at, source_category,
  Postgres)**      severity, persona_relevance.
  ------------------------------------------------------------------

A Vercel Cron triggers the refresh pipeline every 4 hours. The cron
route streams NDJSON with a 10-second heartbeat to keep Vercel\'s edge
proxy from killing the connection during the 60-90 second refresh.

**3. Software Stack**

Every component is open-source or has a free tier. Total stack cost on
the v0.1 footprint: \$0 in licensing, \~\$15-25/month in API + infra.

  --------------------------------------------------------------------------
  **Layer**       **Tech**             **Why this choice**
  --------------- -------------------- -------------------------------------
  **Frontend      Next.js 15           App Router + Server Components +
  framework**                          integrated API routes + first-class
                                       Vercel deploy. Same stack the Block
                                       engineering blog endorses.

  **UI library**  React 18             Standard. Zero-dependency component
                                       (DeepIntelApp.tsx) renders the whole
                                       UI.

  **Styling**     Tailwind CSS v3      Utility-first, zero CSS files except
                                       globals.css, no design tokens to
                                       maintain.

  **Language**    TypeScript strict    strict: true + noEmit. No \`any\`
                                       without a comment explaining why.

  **Database**    Supabase Postgres    Free tier covers the prototype (500
                                       MB). RLS-ready for v0.2 auth.
                                       Includes Auth, Storage, and pgvector
                                       for semantic search.

  **LLM**         Claude Sonnet 4.6    Best-in-class structured-output
                                       reasoning. Prompt caching cuts
                                       per-item cost by \~80% on repeated
                                       calls.

  **LLM SDK**     \@anthropic-ai/sdk   Official client. Recently bumped from
                  \^0.92               0.32 to 0.92 for cache_control +
                                       improved error types.

  **RSS / XML     fast-xml-parser      Battle-tested, ESM-compatible. Used
  parsing**       \^5.7                by Google News, Reddit, and Federal
                                       Register agents.

  **Hosting**     Vercel (Hobby tier)  Free for the prototype.
                                       Edge-deployed. Auto-deploy on git
                                       push to main.

  **Cron**        Vercel Cron          Free with the Vercel plan. Schedule
                                       defined in vercel.json. Currently
                                       every 4 hours.

  **Lint**        ESLint flat config   Modern config. Runs on every commit
                  v9                   via \`npm run lint\`.

  **VCS**         Git + GitHub         Branch-protected main. Vercel
                  (private repo)       auto-deploys main. Dependabot does
                                       weekly dep update PRs.

  **Build agent** Claude Code (in VS   Reads CLAUDE.md as ambient context.
                  Code)                Implements features against the
                                       CLAUDE_CODE_PROMPTS.md playbook.

  **Review        OpenAI Codex (in VS  Reads CODEX.md as ambient context.
  agent**         Code)                Reviews every PR against the
                                       CODEX_REVIEW_PROMPTS.md playbook.
  --------------------------------------------------------------------------

**4. Data Flow End-to-End**

From cron tick to user-visible briefing, eight discrete steps:

1.  Vercel Cron fires at 0 \*/4 (every 4 hours UTC) and POSTs to
    /api/cron/refresh-sources with a CRON_SECRET Bearer token.

2.  The cron route returns a streaming NDJSON response immediately to
    keep Vercel\'s edge proxy from timing out the connection. A
    heartbeat ticker emits \`{event: \"heartbeat\"}\` every 10 seconds
    while work runs.

3.  All seven source agents (Google News, SEC EDGAR, Federal Register,
    Reddit, HackerNews, PR Newswire, sports_tech_investments) execute in
    parallel via Promise.allSettled. A single agent failing doesn\'t
    block the others. Each returns a RawItem\[\] array.

4.  The Reasoner deduplicates against existing items by external_id.
    Crucially, the dedup query is chunked to batches of 20 to avoid
    Supabase\'s PostgREST URL-length cap (an unchunked .in() query with
    hundreds of long Google News URLs would silently return empty data,
    defeating dedup).

5.  New items are capped at MAX_PER_RUN = 55 to control LLM cost. Tier
    reservations are 39/12/4 for priority tiers 1/2/3. Excess
    items wait for the next cron tick (they\'ll surface again on the
    next refresh).

6.  Each item is sent to Claude Sonnet 4.6 with a long,
    deliberately-cacheable system prompt. Concurrency is limited to 3
    (Claude rate limits + cost control). Claude returns: ai_summary,
    per-persona ai_actions map, severity, source_category,
    persona_relevance, tags.

7.  Scored items are bulk-upserted to Postgres with onConflict:
    \"external_id\", ignoreDuplicates: true. Defense-in-depth against
    race conditions between concurrent cron runs.

8.  On the frontend, the user opens DeepIntel and selects a persona. The
    UI calls /api/briefing/:userId/today which reads the profile (source
    weights, severity threshold), pulls the last 72 hours of items
    tagged for that persona, scores each item by \`severity_rank \*
    source_weight\`, and returns the top 3 + the rest sectioned by
    source category.

**5. The AI Agents**

DeepIntel runs two kinds of AI components today (Source Agents and the
Reasoner) with three more planned for v0.2 (Reflector, Evaluator, Goose
orchestrator).

**5.1 Source agents (7 currently live)**

Each source agent is a single Node module exporting one async function
returning RawItem\[\]. Same pattern across all seven --- the
source-agent abstraction is intentionally simple so adding a new feed is
\~30 lines of code.

**Google News RSS agent (src/lib/sources/google-news.ts)**

- **Coverage:** 22 hand-curated queries --- 7 anchor-sponsor sponsorship
  queries, 4 sponsorship-deal queries, 5 competitor queries, 2
  capital/M&A queries, 2 property/league queries, 1 NIL query, 1 general
  sports business query.

- **Refresh:** Every cron tick (every 4 hours).

- **Cost:** \$0 --- Google News RSS has no API key requirement.

- **Per-query limit:** 5 items.

- **Politeness:** 250ms delay between queries, custom Mozilla
  User-Agent.

- **Dedup:** external_id = \`gn:\${link}\` --- the link itself contains
  a unique CEID token from Google News.

**SEC EDGAR agent (src/lib/sources/sec-edgar.ts)**

- **Coverage:** 5 anchor-sponsor public companies (Wells Fargo,
  Prudential, Amazon parent of AWS, HSBC, UnitedHealth). Pulls 8-K,
  10-Q, 10-K, DEF 14A filings.

- **Lookback:** 30 days.

- **Cost:** \$0 --- SEC EDGAR is a free official US government API.

- **Politeness:** 250ms delay between companies, custom User-Agent with
  contact info per SEC fair-use policy.

- **Dedup:** external_id = \`edgar:\${accessionNumber}\` --- SEC
  accession numbers are globally unique.

**Federal Register agent (src/lib/sources/federal-register.ts)**

- **Coverage:** 4 query topics: \"endorsement\" (FTC scope), \"sports
  betting\", \"name image likeness\", \"artificial intelligence
  advertising\".

- **Lookback:** 30 days.

- **Per-query limit:** 10 items.

- **Cost:** \$0 --- Federal Register is a free official API.

- **Dedup:** external_id = \`fr:\${document_number}\`.

**Reddit RSS agent (src/lib/sources/reddit.ts)**

- **Coverage:** 4 subreddits --- r/sportsbiz (direct), r/CFB (NIL),
  r/golf (PGA-adjacent), r/marketing (brand strategy).

- **Per-subreddit limit:** 8 items.

- **Cost:** \$0 --- Reddit RSS is free, but rate-limit-aggressive
  without proper UA + spacing.

- **Politeness:** 1 second delay between subreddits, custom
  DeepIntel-bot User-Agent.

- **Dedup:** external_id = \`reddit:\${atomEntryId}\`.

**5.2 The Reasoner (Claude Sonnet 4.6 --- src/lib/claude.ts)**

This is where the magic happens. The Reasoner takes raw items and
produces structured intelligence. Built around four design choices:

**Design choice #1: long deliberately-cached system prompt**

The system prompt is deliberately \>2048 tokens --- Sonnet 4.6\'s
minimum cacheable prefix length. This means Anthropic caches it after
the first call and shares the cache across all subsequent calls in a
session. Per-item cost drops dramatically because only the (small)
per-item user prompt counts toward the per-call billing tier.

The cached prompt covers:

- Full SportsBiz business context (anchor sponsors, product line,
  competitive landscape)

- Persona descriptions (Steve, Dave, Sarah, Jason --- what each cares
  about, severity threshold)

- Source category definitions (10 categories with disambiguation
  guidance)

- Severity rubric with examples and edge cases

- Output JSON schema with strict format requirements

Per-item user prompt is intentionally small --- just the headline,
source, raw summary, URL, published date. That\'s it. The cached prefix
does the heavy lifting.

**Design choice #2: per-persona action map**

Each item carries a \`Record\<PersonaId, string\>\` of recommended
actions, not a single action. The Reasoner decides what each relevant
persona should do specifically --- Steve gets a strategic angle on a
competitor funding round, Sarah gets the Wells-Fargo-specific angle on a
brand-safety incident, even when they\'re looking at the same item.

The UI honors this: when viewing as one persona, the action shown is
theirs. When viewing the team feed (or browsing as a different persona
than the action\'s owner), the UI shows \"Recommended action for
\[Sarah\]\" with attribution. No more generic \"contact the customer\"
actions.

**Design choice #3: severity rubric with hard floors**

The Reasoner is told to lean low when in doubt --- severity inflation is
the failure mode of news-summarization systems. But two hard floors
exist: any news that names an anchor sponsor and touches their
sponsorship posture, brand safety, marketing leadership, M&A, or
earnings is at minimum medium severity (these are active named accounts
where any churn risk matters). Any direct head-to-head competitor
product launch (Relo Metrics, Kantar) is at minimum high severity.

**Design choice #4: defensive JSON parsing**

Claude usually returns clean JSON, but the parser handles edge cases:
code-fenced JSON blocks, trailing whitespace, partial responses. The
parser uses a regex-extracted JSON match rather than trusting the
response to be a single JSON object.

**5.3 Reflector (planned for v0.2)**

Currently the Reasoner does dedup, summary, severity, action generation,
and persona-relevance in one pass. v0.2 splits the hallucination/dedup
pass into a separate Reflector agent that runs after the Reasoner and
re-checks claims against retrieved sources. Mirrors the Alstom 6-agent
debugging pipeline pattern.

**5.4 Evaluator (planned for v0.2)**

The Evaluator is the agent that closes the feedback loop. The feedback
table already captures every thumbs-up, thumbs-down, save, forward, and
dismiss action. The Evaluator runs weekly, scores yesterday\'s briefings
against actual user behavior, and updates per-user
profile.source_weights so each persona\'s briefing tightens over time.

**5.5 Goose orchestrator (planned for v0.2)**

Currently the cron is a Vercel Cron + custom Next.js route. v0.2 wraps
the same pipeline as a Goose recipe (Block\'s Apache 2.0 agent runtime).
Same architecture, but the recipe is shareable, version-controlled, and
runnable interactively (\"goose run refresh-deepintel\") in addition to
scheduled.

**6. The Reasoner Pipeline in Detail**

This section walks through what happens to one item from the moment a
source agent emits it to the moment it\'s persisted with all AI fields
populated.

**Step 1: Source agent emits a RawItem**

> {
>
> external_id: \"gn:https://news.google.com/\...\",
>
> source: \"google_news\",
>
> source_category: \"client\", // initial guess
>
> source_name: \"Reuters\",
>
> url: \"https://\...\",
>
> headline: \"Wells Fargo announces 12% Q3 marketing reallocation\",
>
> raw_summary: \"Wells Fargo CMO confirmed in Q3 earnings call\...\",
>
> published_at: \"2026-05-01T14:23:00Z\",
>
> tags: \[\"wells-fargo\"\]
>
> }

**Step 2: Reasoner sends item to Claude with cached system prompt**

System prompt is the same long block on every call (cached). User prompt
is just the item fields. Claude is instructed to return JSON only --- no
prose, no markdown.

**Step 3: Claude returns scored output**

> {
>
> \"ai_summary\": \"Wells Fargo\'s CMO confirmed a 12% Q3
> marketing-budget
>
> reallocation toward live-event sponsorships, signaling a meaningful
>
> expansion opportunity for SportsBiz\'s account team.\",
>
> \"ai_actions\": {
>
> \"steve\": \"Brief the board on a likely Wells Fargo expansion ahead
>
> of the next QBR cycle.\",
>
> \"dave\": \"Schedule a strategy call with Wells Fargo CMO to scope
>
> additional AssetROI coverage for live-event activations.\",
>
> \"sarah\": \"Build expansion proposal for Wells Fargo Q4 --- focus on
>
> live-event measurement; loop in Steve before sending.\"
>
> },
>
> \"severity\": \"high\",
>
> \"source_category\": \"client\",
>
> \"persona_relevance\": \[\"sarah\", \"dave\", \"steve\"\],
>
> \"tags\": \[\"wells-fargo\", \"expansion\",
> \"marketing-reallocation\"\]
>
> }

**Step 4: Reasoner upserts to Postgres**

Bulk upsert with onConflict: \"external_id\", ignoreDuplicates: true.
Race-condition-safe between concurrent cron runs.

**Step 5: User reads the briefing**

When Sarah opens DeepIntel, the briefing endpoint pulls items where
persona_relevance contains \"sarah\", scores them by \`severity_rank \*
profile.source_weights\[source_category\]\`, and returns the top 3 plus
sectioned-by-category remainder. The UI shows Sarah\'s specific action;
she sees Steve\'s action on the same item only if she opens the team
feed and inspects the attribution label.

**7. The Cron Pipeline --- Why Streaming Matters**

The cron route at /api/cron/refresh-sources is the only production cron
in the system. Schedule: every 4 hours (0 \*/4 \* \* \* UTC). Manually
triggerable with a CRON_SECRET Bearer token.

The route returns NDJSON streaming output --- not a single JSON
response. This was a real production fix:

> *\"Vercel\'s edge proxy enforces a \~60s response-start timeout
> independent of maxDuration. Without periodic output the edge tears the
> connection down before the function finishes.\" --- comment in
> src/app/api/cron/refresh-sources/route.ts*

The stream emits four event types over the duration of a run:

> {\"event\":\"start\",\"at\":\"2026-05-01T14:00:00Z\"}
>
> {\"event\":\"heartbeat\",\"at_ms\":10000}
>
> {\"event\":\"heartbeat\",\"at_ms\":20000}
>
> {\"event\":\"fetched\",\"at_ms\":35000,\"raw_fetched\":47}
>
> {\"event\":\"heartbeat\",\"at_ms\":40000}
>
> {\"event\":\"heartbeat\",\"at_ms\":50000}
>
> {\"event\":\"heartbeat\",\"at_ms\":60000}
>
> {\"event\":\"heartbeat\",\"at_ms\":70000}
>
> {\"event\":\"complete\",\"ok\":true,\"duration_ms\":78420,
>
> \"raw_fetched\":47,\"inserted\":12,\"scored\":12,
>
> \"skipped_existing\":35,\"errors\":0}

The heartbeat keeps the Vercel edge proxy from killing the connection.
The route\'s maxDuration is 300 seconds; in practice runs complete in
60-90 seconds depending on how many new items survived dedup and need
scoring.

**8. Storage Layer**

Fifteen tables in Supabase Postgres. RLS is enabled on every table as of
B4a (May 2026); service-role-only by default with anon/authenticated
denied. Real Supabase Auth (B4b) replaces the demo cookie next.

  -------------------------------------------------------------------
  **Table**       **Purpose**
  --------------- ---------------------------------------------------
  **profiles**    Per-persona DeepIntel profile. Watchlist, source
                  weights, severity threshold, cadence. Seeded with 4
                  personas at migration time.

  **items**       Every signal pulled from a source agent and scored
                  by Claude. Indexed on published_at,
                  source_category, severity, and persona_relevance
                  (GIN index for array containment queries).

  **briefings**   Pre-assembled per-user daily briefings. Currently
                  computed on the fly; v0.2 caches them for faster
                  page load.

  **feedback**    Implicit + explicit signals from users (open,
                  dismiss, forward, thumbs up/down, save). Indexed on
                  (user_id, action). The Evaluator agent will read
                  this in v0.2.

  **alerts**      Real-time pushes above each user\'s severity
                  threshold. Tracks channels (slack, mobile, email)
                  and acknowledgement timestamps. Wires up in v0.2
                  with the Slack webhook integration.

  **audit_log**   Every agent action --- what tool was called, what
                  args, what hash of the result, any security flags.
                  Governance + future debugging.
  -------------------------------------------------------------------

**9. The Frontend**

Single React component at src/components/DeepIntelApp.tsx. About 700
lines. Renders four views:

- **My Briefing ---** the personalized morning briefing for the
  currently selected persona. Top 3 highest-priority items above the
  fold, then sectioned by source category. Each item shows the
  persona-specific recommended action.

- **Team Feed ---** the shared team intelligence feed. Filter chips by
  source category, sort by highest severity or most recent. Items show
  \"Recommended action for \[persona\]\" with attribution.

- **Ask --- semantic search across all stored items via OpenAI
  text-embedding-3-large (1024 dim) + pgvector with HNSW cosine
  similarity. Falls back to keyword ILIKE if the embedding API is
  unreachable. A server-side Claude synthesis pass still runs after the
  match (telemetry preserved); the UI no longer renders the synthesis
  paragraph above the results.**

Demo login gate replaces the old persona switcher. Sign in as one of
Steve / Dave / Sarah / Jason and the briefing reshuffles to that role
--- same source corpus, materially different briefings per role.
Sign-out + re-login swaps personas during a demo.

Feedback buttons (👍 / 👎 / Save) on every item write to the feedback
table immediately. The Evaluator agent (v0.2) will use these to update
profile source weights weekly.

**10. The Two-Agent Review Chain**

Every non-trivial code change to DeepIntel goes through two AI agents
before merging:

9.  Sam pastes a Build prompt from docs/CLAUDE_CODE_PROMPTS.md into
    Claude Code in VS Code. Claude Code reads CLAUDE.md as ambient
    context, implements the change on a feature branch, opens a PR with
    the standard template filled in.

10. Sam pastes the matching Review prompt from
    docs/CODEX_REVIEW_PROMPTS.md into Codex. Codex reads CODEX.md as
    ambient context, walks the diff, runs the standard checklist + any
    phase-specific checks, returns a structured review (Verdict /
    Blocking / Non-blocking / Nice-to-have / What\'s good / Test
    verification / Confidence).

11. Sam reads Codex\'s verdict. If 🛑 Blocking findings exist, paste
    them back to Claude Code with \"address the blocking findings, push
    to the same branch.\" If only ⚠️ Non-blocking or ✅ Approved, merge.
    Vercel auto-deploys main.

This is the same pattern the CompoundIQ project used to drop QA
false-positive rate from 28% to 0% in one round. Different models =
different blind spots. Builders have \"I just did this so I think it\'s
right\" bias; reviewers don\'t.

CODEX.md includes specific guidance about sandbox limitations (the
reviewer can\'t always reach external URLs, gitignored files, or git
remote metadata) so it doesn\'t manufacture blocking findings out of
environmental constraints. This guidance was added empirically after
observing the pattern across the first round of Phase A reviews.

**11. Security Model**

**v0.1 (current)**

- Service-role Supabase client is server-only. Never imported from a
  \"use client\" file.

- API routes use service-role; frontend never reads the anon client
  (audited before B4a).

- .env.local in .gitignore. .env.example contains placeholder values
  only.

- CRON_SECRET protects /api/cron/refresh-sources,
  /api/cron/deals-maintenance, and every /api/admin/\* route.

- Repo is private on GitHub. Steve, Dave, Jason can be added as
  collaborators at any time.

- All source agents are read-only --- they fetch from public APIs and
  return data. They never write to external systems.

- RLS enabled on every public table (B4a, May 2026). Service-role-only
  by default; anon and authenticated have no policies = deny-by-default.

- Demo login gate replaces the persona switcher. Real Supabase Auth
  (B4b) is the next major PR.

**Updated May 2026 + still-planned**

- \[shipped\] Postgres RLS --- every public table has RLS enabled with
  service-role-only default (B4a, May 2026). Defense-in-depth before any
  HubSpot data lands.

- \[shipped\] profiles.auth_user_id column ready for B4b\'s Supabase
  Auth wire-up.

- \[planned\] Supabase Auth --- email magic-link or password sign-in.
  Each user only sees their own persona; team feed visible to all authed
  users. (B4b --- next major PR.)

- \[planned\] Multi-agent security framework wrapper --- Agent-RBAC for
  any agent that gains write access.

- \[planned\] OpenTelemetry traces --- every agent action logged with
  the action\'s tool, args, result hash, security flags.

- \[planned\] Two-step MCP review when adding new MCP servers ---
  engineering review + security review (Block playbook).

**12. Cost Model**

**v0.1 actual (May 2026)**

  ------------------------------------------------------------------------
  **Component**          **Monthly**       **Notes**
  ---------------------- ----------------- -------------------------------
  **Anthropic API        \$10--25          Per-item cost \~\$0.001-0.003
  (Claude Sonnet 4.6)**                    thanks to system-prompt
                                           caching. \~30 items per cron
                                           run × 6 runs/day × 30 days =
                                           \~5,400 items/month at most.

  **Vercel Hobby**       \$0               Free tier covers the prototype.
                                           Bandwidth, function
                                           invocations, and cron all under
                                           the free limits.

  **Supabase Free Tier** \$0               500 MB DB + 500 MB file
                                           storage + 50K monthly active
                                           users. Currently at \<1%
                                           utilization.

  **Custom domain**      \$0--15/yr        Whatever your registrar
                                           charges. Vercel domain hosting
                                           itself is free.

  **Source data**        \$0               All 4 source agents use free
                                           public APIs (Google News RSS,
                                           SEC EDGAR, Federal Register,
                                           Reddit RSS).

  **Total v0.1**         **\$10--25/mo**   Realistic budget cap: \$50/mo
                                           would let you 2x the cron
                                           frequency and add caching
                                           margin.
  ------------------------------------------------------------------------

**v0.2 projected (with paid sources)**

Paid sources unlock higher-quality feeds: Crunchbase Pro (\$299/mo) for
capital-markets coverage, NewsAPI/NewsCatcher (\$300/mo) for
higher-volume news + per-client tracking, IEG Sponsorship Report
(\~\$100-500/mo) for the deal database, On3 NIL (\$300/mo), Twitter/X
API Basic (\$100/mo) for sentiment. Total v0.2 with all paid sources:
\$1,500-3,000/mo.

For comparison: a single human analyst doing this work manually for one
anchor sponsor costs \$200K+/yr. v0.2 covers all six anchor sponsors at
\<15% of one analyst\'s loaded cost. Adding sponsor #7 is near-zero
marginal.

**13. What\'s Live, What\'s Coming**

**Live in v0.1**

- Multi-persona UI with demo login gate (Steve, Dave, Sarah, Jason)

- Seven free public source agents (Google News, SEC EDGAR, Federal
  Register, Reddit, HackerNews, PR Newswire, sports_tech_investments)

- Claude Sonnet 4.6 Reasoner with severity scoring + per-persona action
  generation + cached system prompt

- AI morning summary on every persona\'s briefing (3-5 sentence Claude
  analyst note)

- Semantic Ask via OpenAI embeddings + pgvector (synthesis runs
  server-side; UI shows ranked results only)

- Sales Intel layer: account chips on every card + \'RECOMMENDED FOR X\'
  owner badge with click-to-correct popover (PR-3 + PR-7)

- DEAL OPS tab: deal lifecycle dashboard with renewal cron at 09:00 UTC,
  overdue detection, escalation logic (PR-5/6)

- Sports Tech Investments filter chip on Team Feed (PR-A)

- Cron-driven refresh every 4 hours with NDJSON streaming + heartbeat

- RLS hardening on every public table (15 total) --- service-role-only
  default (B4a)

- Feedback buttons (thumbs / save) + owner-correction loop wired into
  the recommender

- Stadium-dark UI (Bebas Neue + Inter, navy/cyan/gold)

- Two-agent review chain (Claude Code + Codex)

- Hosted on Vercel with auto-deploy on git push to main

**Recently shipped (May 2026) + planned**

- \[shipped May 2026\] AI morning summary, semantic search, sales-intel
  layer + deal ops + RLS hardening + owner-correction loop --- all
  listed under \'Recently shipped\' above.

- \[planned next\] B4b --- Real Supabase Auth (replaces demo cookie).
  Pre-seed Auth users for the 4 personas, populate
  profiles.auth_user_id, tighten RLS to auth.uid() scoping.

- \[planned next\] PR-2 --- HubSpot owner sync. Schema and route
  designed; waiting on Dave\'s HubSpot workspace access + \'proactive
  deal alignment\' parameter definitions.

- \[planned\] PR-8 --- Governance. audit_log on CRM sync, retention pass
  on reminder_events, proper notes/metadata column to stop overloading
  reminder_events.error_message.

- \[planned\] Reflector agent --- separate hallucination + dedup pass
  after the Reasoner.

- \[planned\] Evaluator agent --- partially shipped via PR-7 owner
  overrides. Remaining piece is a weekly batch that adjusts
  source_weights from accumulated feedback.

- \[deferred\] Real-time Slack alerts on critical severity --- still
  blocked on SportsBiz Slack workspace access.

- \[deferred\] Internal Signals Agent --- wires into AssetROI database.
  Strategic moat.

- \[deferred\] Goose orchestrator --- replace Vercel Cron with a Goose
  recipe.

- \[deferred\] Paid data sources --- Crunchbase Pro, NewsAPI, IEG, On3,
  Twitter/X.

**Future / v0.3+**

- Internal Signals Agent (wires into AssetROI database for sponsor
  dwell-time anomaly detection)

- Per-client sponsor MCP servers with strict OAuth scoping

- Customer-facing AssetROI Bot (same architecture, just with a customer
  harness)

- Profile editor UI (currently profiles edit via Supabase Dashboard)

- SOC2-aligned MLOps posture

**14. References --- Where the Code Lives**

If you want to read the code itself, here\'s the file map:

  -------------------------------------------------------------------------------------------------------------------
  **Concept**                  **File**
  ---------------------------- --------------------------------------------------------------------------------------
  **UI (entire React app)**    src/components/DeepIntelApp.tsx

  **Reasoner (Claude wrapper + src/lib/claude.ts
  system prompt)**             

  **Score-and-store pipeline   src/lib/reasoner.ts
  (dedup + concurrency +       
  upsert)**                    

  **Source agents**            src/lib/sources/{google-news,sec-edgar,federal-register,reddit}.ts

  **Source agent registry**    src/lib/sources/index.ts

  **API endpoints**            src/app/api/{briefing/\[userId\],feed,search,feedback,cron/refresh-sources}/route.ts

  **Postgres schema + seed**   supabase/migrations/0001_init.sql

  **Shared TypeScript types**  src/types/index.ts

  **Supabase client wrappers** src/lib/supabase.ts

  **Cron schedule**            vercel.json

  **Build agent briefing**     CLAUDE.md

  **Review agent briefing**    CODEX.md

  **Build prompts (Claude Code docs/CLAUDE_CODE_PROMPTS.md
  playbook)**                  

  **Review prompts (Codex      docs/CODEX_REVIEW_PROMPTS.md
  playbook)**                  

  **Conventions**              CONTRIBUTING.md

  **PR template**              .github/PULL_REQUEST_TEMPLATE.md

  **Dependabot config**        .github/dependabot.yml
  -------------------------------------------------------------------------------------------------------------------

**15. The Strategic Position**

DeepIntel v0.1 is a working production system that proves the
architectural pattern. Every component is buildable, every dependency is
open-source or has a free tier, every cost is bounded, every agent has a
clear role and a clear next step.

> *The ten Source Agents from the Live Spec exist as the deployment
> plan. Seven are live. Three are scoped. The Reasoner pattern is in
> production. The Evaluator and Reflector are next. The Goose
> orchestrator is the v0.2 unification.*

This is what \"the AI Center of Excellence is operating\" looks like in
practice --- not a slide deck about agents, but agents running every 4
hours against real public data, scoring every item, producing different
briefings for different people, learning from feedback. With four hours
of build time per week and the two-agent review loop running cleanly,
v0.2 ships in 4 weeks.

Late-May 2026 architectural additions

Three architectural pieces added since the previous deep dive:

Sales-intel resolver pipeline (new agent layer)

The reasonAndStore() pipeline now has a third stage after Claude scoring
and embedding generation: account resolution + owner recommendation. The
resolver scans each item\'s headline + ai_summary with word-boundary
regex against the accounts table, writing hits into item_account_links.
The recommender scores each persona on watchlist + persona_relevance +
source_weights + severity, picks the winner with a deterministic
tiebreak, and writes item_owner_recommendations. Admin backfill route
covers historical items. Sales-context aggregator
(src/lib/sales-context.ts) reads both tables for inline hydration on
/api/feed and /api/briefing/\[userId\].

Owner-override learning layer (new closed loop)

PR-7 turns the owner-recommender from a static heuristic into a learning
system. Two new pieces: (1) the owner_overrides table records
per-account corrections; (2) the recommender consults it first, falling
back to the heuristic only when no override exists. Vote increments are
atomic via the record_owner_override Postgres function (single INSERT
\... ON CONFLICT DO UPDATE). Coherence is enforced both at the API layer
and via a CHECK constraint on the feedback table. Override-sourced
recommendations get confidence 1.0 and source = \'override\' so the UI
can render the \"corrected\" styling distinctly.

Deal-lifecycle pipeline (new daily cron)

Independent of the source-refresh cron, a second daily cron at 09:00 UTC
drives the deal-maintenance lifecycle: scan deals nearing renewal,
generate tasks, mark overdue, escalate aged. Same NDJSON streaming
pattern with 10-second heartbeat as refresh-sources. Owner assignment
uses the same deterministic resolver logic --- prefer
item_owner_recommendation if the deal has a source_item_id, fall back to
Dave.

Defense-in-depth at the DB layer (B4a)

RLS on every public table. Service-role bypass keeps existing API routes
working unchanged (every route uses getServiceClient()). Anon and
authenticated have no policies, which means deny-by-default.
Belt-and-suspenders: explicit service_role policies on every table catch
any future config change that disables RLS-bypass. Secured the
record_owner_override Postgres function with security-definer + pinned
search_path + grant-only-to-service_role.

What\'s NOT changed

The Reasoner pipeline retains chunked dedup, MAX_PER_RUN = 55,
concurrency 3, and upsert with ignoreDuplicates. The system
prompt remains above the cache threshold; cache pricing on scoring +
morning-brief calls is preserved. match_items() RPC and its return shape
are unchanged --- every PR audited for that. Demo cookie auth gate is
unchanged (B4b is the next PR).
