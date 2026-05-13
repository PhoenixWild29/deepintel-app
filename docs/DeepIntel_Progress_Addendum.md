**PROGRESS ADDENDUM**

**DeepIntel --- Where We Actually Are**

*Marks the original Live Spec against actual built state. Read alongside
DeepIntel_Live_Spec.docx (the original 4-week plan) and
DeepIntel_Architecture_Deep_Dive.docx (the as-built architecture).*

> **Status note (May 13, 2026 --- main `81184fe`):** This addendum
> was written mid-build and is now historical. The "6 of 10 source
> agents" number below is outdated --- the live count is **7** (added
> Sports Tech Investments tracker since this was written). Three
> major feature surfaces have also shipped since this Addendum and
> are not reflected in the section-by-section walk below: Deal Ops
> (lifecycle + maintenance dashboard + daily cron), real Supabase
> Auth (B4b), and the full Strategic Revenue Engine (Orders 1--3
> live: Comms History, Strategy Oversight Agent, Strategy Dev Agent
> with versioned Reviewer-approved Strategy.md). For the current
> production state read `README.md` and
> `Strategic_Revenue_Engine/Strategic_Revenue_Engine_Whats_Live.md`.

**Headline**

The Live Spec called for a 4-week build to a working v0.1 demo. We\'ve
shipped the core in roughly one weekend of focused build time, with
two-agent review on every change. The architecture matches the spec; the
source agent count starts at 7 of the 10 specified (Google News, SEC
EDGAR, Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech
Investments) and the framework for adding the rest is in place.

> *\"Two weeks ago this was a slide deck. Today it\'s a clickable
> prototype. Four weeks from today it\'s a production system Steve and
> Jason use every morning.\" --- DeepIntel_Live_Spec.docx, May 2026.
> Status: ahead of schedule on architecture, on schedule on rollout.*

**Spec Section 3 --- Source Agent Catalog: built vs. planned**

  --------------------------------------------------------------------
  **Agent (from spec  **Status**   **Notes**
  §3)**                            
  ------------------- ------------ -----------------------------------
  **3.1 Capital /     Partial      Currently covered via Google News
  M&A**                            queries (\"sports tech funding\",
                                   \"sports technology
                                   acquisition\") + SEC EDGAR for the
                                   public anchor sponsors. Crunchbase
                                   Pro paid integration deferred to
                                   v0.2.

  **3.2 Client News   Live (free   Six anchor sponsors covered via
  Agent (per          tier)        dedicated Google News queries + 5
  anchor)**                        of 6 covered via SEC EDGAR (AAA is
                                   private, no EDGAR feed).
                                   NewsAPI/NewsCatcher paid upgrade in
                                   v0.2.

  **3.3 Sponsorship   Partial      Google News covers \"sponsorship
  Deals**                          deal sports extends/renews/signs\",
                                   NFL deal, PGA TOUR deal queries.
                                   IEG paid database deferred to v0.2.

  **3.4 Competitor    Live         Dedicated Google News queries for
  Intel**                          Genius Sports, Relo Metrics,
                                   TwelveLabs, Kantar/Hookit, GumGum.

  **3.5 Property /    Partial      Google News for PGA TOUR media
  League**                         rights + NCAA NIL ruling + r/golf
                                   via Reddit. Direct league RSS feeds
                                   in v0.2.

  **3.6 NIL /         Partial      Google News \"NIL deal
  Athletes**                       collegiate\" + r/CFB via Reddit.
                                   On3 + Opendorse paid integrations
                                   in v0.2.

  **3.7 Regulatory /  Live         Federal Register API covers FTC
  Legal**                          endorsement rulings, sports
                                   betting, NIL legislation, AI
                                   advertising. Free official API.

  **3.8 Social        Partial      r/sportsbiz, r/CFB, r/golf,
  Sentiment**         (Reddit      r/marketing live via Reddit.
                      only)        Twitter/X paid API in v0.2.

  **3.9 Brand Safety  Planned v0.2 SecureAI integration deferred ---
  / Deepfake**                     still scoped, not yet built.

  **3.10 Internal     Planned v0.2 AssetROI database hookup deferred
  Signals**                        --- needs SportsBiz infra access
                                   first.
  --------------------------------------------------------------------

**Spec Section 5 --- Reasoning Pipeline: built vs. planned**

  ---------------------------------------------------------------------
  **Agent (from spec  **Status**    **Notes**
  §5.1)**                           
  ------------------- ------------- -----------------------------------
  **Planner**         Live          v0.1 reads the user\'s profile
                      (collapsed)   (source weights, severity
                                    threshold) inline in the briefing
                                    route. Will split into a dedicated
                                    agent in v0.2.

  **Retrievers        Live          All four source agents run in
  (parallel)**                      parallel via Promise.allSettled.
                                    Single failure doesn\'t block
                                    others.

  **Reasoner**        Live          Claude Sonnet 4.6 with cached
                                    \>2048-token system prompt.
                                    Per-persona action map. Cost
                                    \~\$0.001-0.003 per item.

  **Reflector**       Planned v0.2  Currently inline in the Reasoner.
                                    Will split into a dedicated
                                    hallucination + dedup agent in
                                    v0.2.

  **Finalizer**       Live          Briefing assembly happens in the
                      (collapsed)   API route. Will move into a
                                    dedicated agent in v0.2 to support
                                    pre-computed briefings.

  **Evaluator         Planned v0.2  Feedback table
  (async)**                         (👍/👎/Save/Forward/Dismiss) is
                                    live and writing. The Evaluator
                                    agent that reads it weekly and
                                    updates profile.source_weights
                                    ships in v0.2.
  ---------------------------------------------------------------------

**Spec Section 10 --- 4-Week Build Plan: actual progress**

  ------------------------------------------------------------------------
  **Spec week**       **Status**   **What actually shipped**
  ------------------- ------------ ---------------------------------------
  **Week 1 ---        ✅ Done      Supabase + Vercel + Goose framework
  Foundation + first               stood up. Four source agents shipped
  3 source agents**                (one ahead of plan: Reddit). Frontend
                                   points at real API. End-of-week
                                   artifact achieved.

  **Week 2 ---        Partial      Reasoner with cached system prompt +
  Reasoning                        per-persona actions live. Severity
  pipeline + 4 more                scoring + recommended action live.
  agents**                         Cross-referencing logic in prompt; full
                                   Reflector split deferred to next
                                   sprint. Internal Signals not yet wired
                                   (needs AssetROI infra).

  **Week 3 ---        Partial      Per-persona action attribution shipped
  Personalization +                (week-3 deliverable, hit early).
  remaining agents +               Real-time push to Slack scheduled for
  alerts**                         next sprint. Auth scheduled for next
                                   sprint.

  **Week 4 ---        In progress  Stadium-dark UI theme shipped. Two-step
  Polish + recipes +               MCP review pattern documented in
  governance review**              CONTRIBUTING.md. Two-agent review chain
                                   (Claude Code + Codex) operational.
                                   Recipes for /weekly-sponsor-report etc.
                                   scheduled for next sprint.
  ------------------------------------------------------------------------

**Things shipped that weren\'t in the original spec**

These are improvements the build process surfaced that weren\'t
anticipated when the Live Spec was written:

**Per-persona action map**

The original spec called for one recommended action per item. The actual
implementation produces different actions for different personas on the
same item --- Steve gets a strategic angle, Sarah gets the
Wells-Fargo-specific angle, Jason gets the AI/competitive angle. This is
materially better than the spec described and was flagged by Codex
during review.

**System-prompt caching**

The spec didn\'t specify how to control LLM cost. The actual
implementation uses a deliberately long (\>2048 token) system prompt
that triggers Sonnet 4.6\'s prompt cache, dropping per-item cost by
\~80% on subsequent calls in a session. Per-item cost is now
\$0.001-0.003 vs. the spec\'s projected \$0.005-0.015.

**NDJSON streaming cron with heartbeat**

Discovered during the first deploy: Vercel\'s edge proxy enforces a
\~60-second response-start timeout independent of the function\'s
maxDuration. Without periodic output, the connection gets killed before
the 60-90 second refresh finishes. Solution: cron route returns NDJSON
with a 10-second heartbeat ticker. Real production fix not in the spec.

**Chunked dedup queries**

Discovered during testing: a single \`.in(\"external_id\", \[\...\])\`
Supabase query with hundreds of long Google News URLs (URL-encoded
\~700+ bytes each) silently returned empty data because PostgREST has a
\~8KB URL cap. Defeated dedup, would have burned \~30 Claude calls per
run on duplicates. Fix: chunk the dedup queries to batches of 20 (\~5KB
encoded). Caught by Codex review.

**Two-agent review chain (Claude Code + Codex)**

The Live Spec mentions \"two-agent review chain\" only in passing. The
actual implementation is a fully-codified workflow: CLAUDE.md briefing
for the build agent, CODEX.md briefing for the review agent, paired
prompt playbooks (CLAUDE_CODE_PROMPTS.md, CODEX_REVIEW_PROMPTS.md) for
every task, structured review template. Mirrors the CompoundIQ pattern
that took false-positive rate from 28% to 0% in one round.

**Stadium-dark UI theme**

The spec didn\'t describe a theme. The actual UI uses a custom
stadium-dark theme --- radial gradients on a deep navy background
(#0A1929), accent blue (#00B4D8) and accent gold (#FFB400), Inter for
body and Bebas Neue for display, custom box shadows for critical/high
severity. ESPN/arena vibe. Looks production-grade rather than prototype.

**Cost --- actual vs. projected**

Spec projected \$1,150-4,000/month for the pilot (mostly paid data feeds
at \$700-2,200).

Actual v0.1 cost: \$10-25/month.

The delta is because v0.1 ships against free public data sources only.
Paid sources (Crunchbase, NewsAPI/NewsCatcher, IEG, On3, Twitter/X) are
the v0.2 unlock that brings the spec\'s higher numbers into play. Even
at full v0.2 spend, the pilot is materially cheaper than one human
analyst\'s loaded compensation for the same work.

**v0.2 priority order (what ships next)**

Based on what\'s most-frequently-requested vs. what unlocks the next
stage of value:

- **1. Real-time Slack alerts on critical severity.** Highest-leverage
  UX win --- turns DeepIntel from \"a place I check\" into \"something
  that finds me when it matters.\" One PR, \~half a day with two-agent
  review.

- **2. Supabase Auth + per-persona scoping.** Required before any
  external user (Steve, Dave, real anchor account managers, Jason) gets
  the URL. Two PRs.

- **3. Reflector agent split.** Separate hallucination + dedup pass.
  Cleaner architecture, also surfaces Reasoner mistakes that the inline
  check might miss.

- **4. Evaluator agent + feedback loop.** Wires the 👍/👎 buttons that
  already write to Postgres into a weekly profile-source-weights update.

- **5. Internal Signals agent.** Hooks DeepIntel into AssetROI database.
  The strategic moat --- nobody else can build this.

- **6. Goose orchestrator integration.** Replace Vercel Cron with a
  Goose recipe. Same pipeline, but interactively-runnable + sharable as
  a workflow file. Sets up the full Block stack story.

- **7. Semantic search via pgvector.** Replace keyword Ask tab with
  embedding-backed semantic search.

- **8. Paid data sources.** Crunchbase Pro, NewsAPI, IEG, On3,
  Twitter/X. One source agent per PR, in priority order.

Update Addendum - Mid-May 2026 build progress

Several items moved from the v0.2 priority list into v0.1 ahead of
schedule, and one new architectural piece (the AI morning summary) was
added in response to stakeholder demo feedback. Listed in the order they
shipped:

Two more source agents shipped (4 to 6)

PR Newswire RSS and Hacker News (via Algolia search API) joined the four
original sources. PR Newswire pulls press releases - sponsorship deal
flow, brand announcements - and tags items with source_category
\"deals\" if they match sponsorship keywords (sponsor, partnership,
endorsement, extends, renews, naming rights, official partner), else
\"news\". Hacker News fans out one query per AI/agent ecosystem topic
(Anthropic, Claude, Cursor, Goose, MCP, agent framework, TwelveLabs) and
filters to items with at least 50 HN points to drop low-signal Show HN /
forum noise. Both follow the existing source-agent abstraction - added
in single PRs each.

Semantic search via pgvector (v0.2 priority #7 - shipped)

The Ask tab is now embedding-backed via OpenAI text-embedding-3-large at
1024 dimensions stored in pgvector with an HNSW index for cosine
similarity. Queries that wouldn\'t match keyword-wise - \"competitor
moves in AI\", \"anchor sponsor at risk\" - now return
semantically-relevant items with a similarity score. Falls back to
keyword ILIKE if the embedding API is unreachable. \~300 historical
items backfilled via a one-shot admin route.

Demo-grade login gate

The persona switcher in the header is gone. Each persona now has a demo
username + password (steve/steve2026, dave/dave2026, etc., displayed
directly on the login page so you don\'t have to memorize them
mid-demo). Sign in as one persona, see only their briefing. Team Feed
and Ask remain shared by design. This is intentionally demo-grade - when
v0.2 ships to real users, swaps cleanly to Supabase Auth (priority #2 on
the original v0.2 list).

AI morning summary (NEW - not in original spec)

Each persona\'s briefing now opens with a 3-5 sentence Claude-written
morning brief in the analyst voice from the system prompt. Generated by
the cron at the end of every run, persisted into the existing briefings
table by (user_id, UTC date), rendered above the items. The cron stores
the exact item IDs the brief was written about so the rendered cards
always match what the brief is talking about. Same system-prompt cache
as scoring - these calls land at cache-read pricing.

Ask synthesis (NEW - not in original spec)

Above the search results in the Ask tab, a 2-paragraph Claude-written
synthesis interprets the matched items as a coherent story rather than a
list. Triages: dominant theme, what deserves attention, what\'s noise,
optional \"Watch this:\" line for live threads. Honest about weak
matches - if fewer than 2 results have similarity \>= 0.5, the synthesis
says so rather than forcing a narrative. 25-second timeout with
fail-soft (results render normally if synthesis times out).

Stadium-dark UI redesign

Replaced the generic light Tailwind look with a deep navy + electric
blue + gold palette, Bebas Neue display + Inter body, severity glows on
critical items, accent-blue active states on nav and persona pills.
ESPN/arena visual language. Looks production-grade rather than
prototype, on purpose - the framing matters in a stakeholder demo.

v0.2 priority order - updated

After this batch, the remaining v0.2 work, in approximate priority
order:

1\. Real-time Slack alerts on critical severity. Highest-leverage UX
win - turns DeepIntel from \"a place I check\" into \"something that
finds me when it matters.\" Deferred until SportsBiz Slack workspace
access is available.

2\. Supabase Auth + per-persona scoping. Replaces the demo-grade login
gate with real magic-link auth + RLS policies. Required before external
users get the URL.

3\. Reflector agent split. Separate hallucination + dedup pass.

4\. Evaluator agent + feedback loop. Wires the existing thumbs-up/down
buttons into a weekly profile-source-weights update.

5\. Internal Signals agent. Hooks DeepIntel into the AssetROI database.
Strategic moat - nobody else can build this.

6\. Goose orchestrator integration. Replace Vercel Cron with a Goose
recipe. Same pipeline, but interactively-runnable + sharable as a
workflow file.

7\. Paid data sources. Crunchbase Pro, NewsAPI, IEG, On3, Twitter/X. One
source agent per PR.

Late-May 2026 --- Sales Intel + Deal Ops + Security Hardening

Six PRs landed between May 4 and May 5 covering the four asks Dave and
Steve raised in the May 4 meeting plus Steve\'s \"RBAC before HubSpot\"
security gate. All shipped to production. Listed in merge order:

PR-1 --- Sales-intel schema foundation (commit 72a2133)

Five new tables: accounts (company directory, no PII), account_people
(empty by design --- Steve\'s privacy concern), crm_links (HubSpot IDs
only), item_account_links (joins news items to companies),
item_owner_recommendations (per-item suggested owner). All FK on-delete
policies follow the rule: cascade for strict children, set null for
history-bearing references. Schema-only PR --- no UI, no API surface
yet.

PR-3 --- Heuristic resolver + UI (commit 1f78f9d)

First demo-visible sales-intel piece. Three things on every card now:
(1) cyan \"Likely Account\" chips for any company DeepIntel can match in
the headline / summary (Wells Fargo, PGA TOUR, ESPN, Nike, etc.); (2)
gold \"RECOMMENDED FOR X\" badge picking the best persona for that item;
(3) thumbs-up / thumbs-down + \"Save\" buttons unchanged. Resolver is
word-boundary regex against \~36 seeded public sports brands. Owner
recommender scores each persona on watchlist hits, persona_relevance
match, profile.source_weights, severity bonus --- deterministic tiebreak
(steve \> dave \> sarah \> jason). Cron runs the resolver inline after
scoring; admin backfill route covers existing items.

PR-A --- Sports tech investment source (commits 6d013c6, f3ed0b6)

New \"investment\" source_category with a dedicated lime filter chip on
the Team Feed. Three feeds: 7 Google News RSS queries scoped tightly to
sports-tech VC (\"sports tech funding OR Series A/B/C/D\", \"sports
betting funding round\", \"esports investment\", etc.), Crunchbase News
RSS filtered to sports-tech keyword + entity allowlist matches,
SportTechie RSS as passthrough. 8-second per-feed timeout via
AbortController so a slow feed can\'t dominate the cron. Per-persona
weights: Steve 0.95 (capital strategy + investment narrative), Jason 0.9
(AI/tech moves), Dave 0.6 (account context), Sarah 0.3 (low priority ---
Wells Fargo focus). Backfilled the existing feed and \~15 real items
with source_category \"investment\" landed.

PR-5 + PR-6 --- Deal Ops dashboard + renewal cron (commit 2c728a2)

Brand-new top-level \"DEAL OPS\" tab between TEAM FEED and ASK. Three
panels: UPCOMING RENEWALS / OVERDUE FOLLOW-UPS / ESCALATIONS. Each card
shows account chip, \"renewal in N days\", contract end date, deal
amount, owner badge, and a \"Mark followed up\" button. Three new tables
(deals, deal_tasks, reminder_events) with the same FK on-delete rule as
PR-1, plus a partial unique index ensuring one open renewal_outreach
task per deal at a time.

Daily deals-maintenance cron at 09:00 UTC runs four phases: (1) generate
renewal_outreach tasks for deals 180 days from end_date (200-day display
window gives a 20-day buffer); (2) mark tasks overdue when due_date
passes without a follow-up; (3) escalate tasks where last_follow_up_at
is older than 14 days; (4) write auditable reminder_events rows for
every action. NDJSON streaming with the same heartbeat pattern as
refresh-sources. Owner assignment is deterministic: prefer
item_owner_recommendation if the deal has a source_item_id, else fall
back to Dave (anchor-relationship owner). Seed migration ships \~10
public-knowledge sponsorship deals (Wells Fargo / PGA TOUR, AAA /
NASCAR, AWS / Bundesliga, etc.) so the dashboard isn\'t empty for the
demo.

B4a --- RLS hardening before HubSpot (commit cb7313a)

Steve\'s literal ask: \"review LLM-to-database security risks to ensure
RBAC is robust before HubSpot integration.\" Done. RLS enabled on every
public table (14 total). Service-role-only by default --- anon and
authenticated have no direct policies, which means deny-by-default.
Every existing API route uses getServiceClient(), which bypasses RLS, so
zero behavior change for the app. Even if a future bug exposed the anon
client, the database itself denies the read. profiles.auth_user_id
column added (NULL for now) so B4b can map Supabase Auth users to
personas. Belt-and-suspenders: explicit service_role policies on every
table catch any future config change that disables RLS-bypass.

PR-7 --- Owner-correction feedback loop (commit de230a0)

Closes the loop on the thumbs-up / thumbs-down feedback the system has
been collecting. Click any \"RECOMMENDED FOR X\" badge --- popover opens
with four persona chips. Pick the right one and the system writes an
owner_overrides row keyed by (account_id, corrected_user_id). Future
items linked to that account auto-route to the corrected persona,
bypassing the heuristic. Override-sourced badges show in emerald with
checkmark + \"(corrected)\" subtag so users see the system has learned.
Atomic Postgres RPC for vote-increment safety; DB-layer CHECK constraint
enforces feedback coherence (caught one three-valued-logic bug in
review). One vote = one override for v0.1; min_votes threshold deferred
until oscillation is observed in practice. Admin route GET
/api/admin/owner-overrides lists everything the system has learned.

v0.2 priority order --- updated

After this batch the four meeting asks are fully demo-visible plus the
security gate. Remaining work, in priority order:

1\. B4b --- Real Supabase Auth. Replace the demo cookie with magic-link
or password sign-in, pre-seed Supabase Auth users for the four personas,
populate profiles.auth_user_id, tighten RLS policies to auth.uid()
scoping. Necessary before any non-demo user accesses the app.

2\. PR-2 --- HubSpot owner sync. Now unblocked from the security side.
Still needs Dave\'s HubSpot workspace access + the \"proactive deal
alignment\" parameters Dave is supposed to define.

3\. PR-8 --- Governance. Audit-log inserts around CRM sync, retention
pass on reminder_events (currently grows unbounded), proper
notes/metadata jsonb column on reminder_events to stop overloading
error_message.

4\. Real-time Slack alerts --- still deferred until SportsBiz Slack
workspace access is available.

5\. Reflector agent split --- separate hallucination + dedup pass.

6\. Evaluator agent --- partially shipped via PR-7\'s override loop. The
remaining piece is a weekly batch that adjusts source_weights from
accumulated overrides + thumbs feedback.

7\. Internal Signals agent --- hooks DeepIntel into the AssetROI
database. Strategic moat.

8\. Goose orchestrator --- replace Vercel Cron with a Goose recipe.

9\. Paid data sources --- Crunchbase Pro, NewsAPI, IEG, On3, Twitter/X.
