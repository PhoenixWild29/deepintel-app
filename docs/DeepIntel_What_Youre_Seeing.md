**DEEPINTEL --- WHAT YOU\'RE LOOKING AT**

**A live working app, with real data, scoring real news for each of you
every 4 hours.**

*Live URL: <https://deepintel-app.vercel.app> · v0.1 · May 2026*
*Post-build refresh: May 13, 2026 --- main `81184fe`*

> **What's new since this document was first written:** Three major
> tabs have been added beyond the briefing / team feed / search /
> ask surface this document walks you through. (1) **Deal Ops** ---
> renewals dashboard, overdue follow-ups, escalations, with a daily
> 09:00 UTC cron that keeps it fresh. (2) **Revenue Engine** ---
> per-prospect Implementation + Outreach generation grounded in
> Strategy.md, with a separate-LLM Oversight Agent that flags
> drift, Acknowledge / Escalate / Regenerate Reviewer actions, and
> a High-flag block on the approval gate. (3) **Strategy admin** ---
> versioned, Reviewer-approved Strategy.md with version history +
> diff view (admin/reviewer roles only, link at the top of the
> Revenue Engine tab). Login is now real Supabase Auth, not the
> demo cookie this document mentions.

**In one paragraph**

DeepIntel is the personalized intelligence app we discussed --- every
employee gets their own AI-powered briefing, plus a shared team feed of
everything happening across our market. This is real, working, and live.
Open it in any browser, sign in as each of the four demo accounts (creds
shown on the login page) to see how the briefing reshuffles per role,
and click any item to read the source. Every 4 hours the system pulls
fresh news from seven free public data sources (Google News, SEC EDGAR,
Federal Register, Reddit, PR Newswire, HackerNews, Sports Tech
Investments), sends each new item to
Claude Sonnet 4.6 for scoring, and writes structured intelligence to the
database --- severity (critical/high/medium/low), source category (10
buckets), per-persona recommended actions, and tags. The four personas
(Steve, Dave, a placeholder Wells Fargo account manager, Jason) are
illustrative until we wire real SportsBiz user accounts --- that\'s a
one-day change.

**What\'s real, what\'s illustrative**

**Real:** Every news item, every SEC filing, every regulatory ruling,
every Reddit post shown on the site. All pulled from public APIs every 4
hours. The Claude-generated summaries, severity scores, and per-persona
recommended actions are all real outputs against the real items.

**Real and new since the last version:** Each item now carries a
different recommended action for each persona. When you\'re viewing
Steve\'s briefing, you see the action for Steve. When you switch to
Sarah, the same item shows Sarah\'s action --- different angle, same
source. In the team feed, items show \"Recommended action for
\[persona\]\" with attribution.

**Illustrative:** The four personas and their watchlists are
placeholders. Real SportsBiz personas + real watchlists = a one-day
change once we agree on names.

**Not yet wired:** Internal SportsBiz signals (AssetROI dwell-time
anomalies, account-health scores) --- that hooks up once we agree to
wire DeepIntel into the existing AssetROI database.

**Three things to try**

- **Switch personas at the top right.** Watch the briefing reshuffle.
  The same source data produces materially different briefings for a CEO
  vs. a CMO vs. an account manager vs. a CAIO --- including different
  recommended actions on the same items.

- **Click \"Team Feed\" and filter by source.** Try \"Competitor Intel\"
  or \"Capital / M&A.\" This is the shared app surface --- every
  employee can browse what everyone\'s seeing. Each item displays which
  persona the recommended action is for.

- Click \"Ask\" and try a semantic query. e.g., \"competitor moves in
  AI\", \"anchor sponsor at risk\", \"PGA TOUR sponsorship news\".
  Returns similarity-ranked items across every source - meaning matches,
  not just keyword matches - plus a 2-paragraph Claude-written synthesis
  above the results that triages what matters and what\'s noise.

**How the data refresh works**

Every 4 hours, a scheduled job runs six source agents in parallel:

- **Google News RSS ---** 22 hand-curated queries covering all six
  anchor sponsors, sponsorship deals, every named competitor (Genius
  Sports, Relo Metrics, Kantar, GumGum, TwelveLabs), capital markets,
  PGA / NCAA / NIL.

- **SEC EDGAR ---** Public 8-K, 10-Q, 10-K, DEF 14A filings for Wells
  Fargo, Prudential, Amazon (AWS parent), HSBC, UnitedHealth.

- **Federal Register ---** FTC endorsement rulings, sports-betting law,
  NIL legislation, AI-advertising compliance.

- **Reddit ---** r/sportsbiz, r/CFB (NIL), r/golf (PGA), r/marketing
  (brand strategy).

Each new item goes through Claude Sonnet 4.6 --- which has been given
full SportsBiz business context (the six anchor sponsors, our product
line, our competitors, who each persona is and what they care about).
Claude returns a 1-3 sentence summary, a per-persona action map,
severity, source category, persona-relevance, and tags. Items are
deduplicated by source ID, capped at 30 new items per run for cost
control, and written to Postgres.

**What\'s coming next (v0.2 --- next 2-4 weeks)**

- Real SportsBiz personas wired in --- Steve, Dave, real anchor account
  managers, Jason. Replaces the placeholder Sarah.

- Internal Signals agent hooked into AssetROI database --- dwell-time
  anomalies, sponsor-health scores.

- Real-time push to Slack DM when severity = critical.

- Supabase Auth --- each user signs in and only sees their persona; team
  feed visible to all authed users.

- Profile editor --- each user adjusts their own watchlist and source
  weights.

- Semantic search via pgvector + embeddings (currently keyword-only).

- Goose orchestrator integration --- the cron runs as a Goose recipe so
  the whole pipeline becomes a sharable workflow file.

- Reflector + Evaluator agents --- separate hallucination check +
  feedback loop that retrains per-user source weights weekly.

**How to give me feedback**

Three ways:

- Use the 👍 / 👎 / Save buttons on any item. Those signals feed
  directly into the Evaluator agent (when it ships in v0.2) and tighten
  what each persona sees over time.

- Email me anything --- items that should be more or less prominent,
  sources that should be added, queries that returned junk, recommended
  actions that miss the mark.

- Schedule 30 minutes whenever you want a live walkthrough.

**Cost + scale**

Running on free public data sources only --- Google News, SEC EDGAR,
Federal Register, Reddit. Total operating cost right now: \$10-25/month
(Anthropic API + Vercel free tier + Supabase free tier). When we add
paid sources (Crunchbase Pro, NewsAPI/NewsCatcher, IEG Sponsorship
Report, On3 NIL database, Twitter/X API), cost moves to
\~\$1,500-3,000/month for the full live spec --- still well under 15% of
what one human analyst costs to do this manually for one anchor sponsor.

**How it was built**

Two AI agents working as a build-and-review pair:

- **Claude Code (build agent)** implements features against a structured
  prompt playbook. Reads project context automatically.

- **Codex (review agent)** independently reviews every PR, returns
  structured findings (Blocking / Non-blocking / Nice-to-have) before
  merge.

Same two-agent loop pattern that took the CompoundIQ project\'s QA
false-positive rate from 28% to 0% in one round. Different models =
different blind spots. The codebase has an ambient briefing for each
agent (CLAUDE.md and CODEX.md) and a paired prompt playbook for each
(docs/CLAUDE_CODE_PROMPTS.md and docs/CODEX_REVIEW_PROMPTS.md). Every
non-trivial change --- new source agent, schema change, auth work ---
goes through both agents before merging to main, after which Vercel
auto-deploys.

> *\"Internal AI that every employee feels every morning is the fastest
> possible proof that the AI Center of Excellence is real.\"*

What\'s new since the last walkthrough

Three product additions and a UI rework have shipped since you last saw
this app. Each is visible the moment you log in:

AI morning summary at the top of every briefing

Above the day\'s items, your view now opens with a 3-5 sentence morning
brief written in the analyst voice - what matters today, what to skip,
and a \"Watch this week\" line when there\'s an ongoing thread. It\'s
different per persona: Steve gets a capital/board frame, Dave gets the
client deliverable frame, Sarah gets the Wells Fargo specifics, Jason
gets the AI ecosystem frame. Same source items, four different lenses.

Ask synthesis - semantic search + interpretation

The Ask tab is now embedding-backed semantic search (powered by OpenAI
embeddings + pgvector under the hood) - meaning matches, not just
keyword matches. Above the results, a 2-paragraph synthesis interprets
the matched items as a coherent story: dominant theme, what deserves
attention, what\'s noise. Try queries like \"competitor moves in AI\" or
\"anchor sponsor at risk\" - neither has a literal keyword match
anywhere in the data, and both return useful, ranked results with a
written-up analyst take above them.

Demo login gate

You now sign in as one of the four personas instead of switching
personas in a header dropdown. The login page shows the four demo
accounts (steve / dave / sarah / jason - passwords shown on the page)
with one-click quick-login buttons. Each persona only sees their own
briefing; the Team Feed and Ask tabs remain shared. This is demo-grade
auth - real Supabase Auth replaces it when v0.2 ships to actual users.

Stadium-dark UI

Visual rework: deep navy background, electric blue and gold accents,
Bebas Neue display + Inter body, pulsing severity dots on critical
items. ESPN/arena vibe. Looks production-grade rather than prototype.

Six source agents now, not four

PR Newswire RSS and Hacker News (via Algolia, points-threshold filtered)
joined Google News, SEC EDGAR, Federal Register, and Reddit. The HN
agent is targeted at AI/agent ecosystem signal for the CAIO persona
(Anthropic, Claude, Cursor, Goose, MCP, TwelveLabs). PR Newswire
auto-tags sponsorship-deal items via keyword match and routes them into
the deals category.

What\'s new since the last walkthrough (late May 2026)

Five product surfaces shipped between May 4 and May 5. Each is visible
the moment you log in:

Account chips on every card

Cyan tags identify which public companies DeepIntel matched in each
headline --- Wells Fargo, PGA TOUR, ESPN, Nike, NFL, AWS, etc. Up to two
per card with a \"+N more\" overflow. PII-safe by design: the
decision-maker contact info Dave asked about in the May 4 meeting is out
of scope per Steve\'s privacy concern, so the system tracks companies,
not people.

\"Recommended for X\" owner badge

Each card with a linked account also shows a gold badge naming the best
persona for it (Steve / Dave / Sarah / Jason). Computed from persona
watchlist matches, source-category weights, and severity. Different
personas see different recommendations on the same card --- the badge is
hidden when the recommended persona is the one viewing.

Owner-correction popover (the new headline feature)

Click any owner badge --- a small popover opens with the four persona
chips. Pick the right one. The badge updates immediately to emerald with
a checkmark and \"(corrected)\" subtag, and the system records an
override keyed to that account. From the next cron run forward, every
item linked to the same account auto-routes to your pick. This is the
visible feedback loop --- DeepIntel learns who owns what.

Sports Tech Investments filter

New lime chip on the Team Feed: SPORTS TECH INVESTMENTS. Click it to see
only funding rounds, M&A, and investment news in sports-tech and
adjacent (sports betting, fan engagement, esports). Pulls from
Crunchbase News, SportTechie, and seven targeted Google News queries.
This is the concrete answer to Dave\'s ask in the May 4 meeting for
\"connectivity to the investment side of the industry.\"

DEAL OPS tab

Brand-new top-level tab between TEAM FEED and ASK. Three panels:
UPCOMING RENEWALS / OVERDUE FOLLOW-UPS / ESCALATIONS. Each card shows
the account chip, days-to-renewal countdown, contract end date, deal
amount, the assigned owner, and a \"Mark followed up\" button. A daily
cron at 09:00 UTC generates renewal tasks 180 days before each contract
ends --- the six-month notification Dave asked for in the May 4 meeting.
Demo seed: ten public-knowledge sponsorship deals (Wells Fargo / PGA
TOUR, AAA / NASCAR, AWS / Bundesliga, etc.) clustered in the next 12-24
months so the panels have something to show.

Behind the scenes: RLS hardening

No UI change, but worth flagging because Steve specifically asked for
it. Row-Level Security is now enabled on every database table.
Service-role-only by default --- even if a future bug exposed the
public/anon client, the database itself denies the read. This is the
defense-in-depth gate Steve called out as a prerequisite to wiring up
HubSpot.
