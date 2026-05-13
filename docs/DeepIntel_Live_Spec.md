**LIVE SPEC v0.2**

**DeepIntel --- From Prototype to Live Demo**

> **Status note (May 13, 2026 --- main `81184fe`):** This is the
> original "prototype-to-demo" planning spec. It is preserved as a
> historical record; do not treat it as current architecture. The
> two biggest deltas between this spec and what actually shipped:
> (1) the live app runs **7 source agents** as standalone TypeScript
> modules under `src/lib/sources/`, not 10 Goose-extension-wrapped
> MCP servers. The Goose orchestration layer is deferred to v0.2.
> (2) Three major feature surfaces shipped that this spec doesn't
> describe: Deal Ops (with maintenance dashboard + daily cron), real
> Supabase Auth (B4b), and the full Strategic Revenue Engine
> (Orders 1--3 live --- Comms History, Strategy Oversight Agent,
> Strategy Dev Agent with versioned Reviewer-approved Strategy.md).
> Current state is documented in `README.md` and
> `Strategic_Revenue_Engine/Strategic_Revenue_Engine_Whats_Live.md`.

*Source-by-source data feed catalog, MCP server designs, reasoning
pipeline, deployment architecture, and a 4-week build plan that takes
the static prototype to a working live demo Steve and Jason can interact
with against real SportsBiz data.*

**1. Executive Summary**

The DeepIntel HTML prototype proves the concept. This spec is the
plumbing --- what it takes to swap mock data for live feeds and have a
working production demo Steve and Jason can use every morning.

The architecture is straightforward and entirely buildable on the Block
Goose + MCP + Recipes stack. Reuses the existing HTML frontend (just
changes the data fetching layer), adds a thin serverless API on Vercel,
and runs ten Source Agents as Goose extensions wrapping MCP servers.

**Headline numbers:**

- 4 weeks to a live demo with Wells Fargo + Prudential + UnitedHealth
  lit up end-to-end.

- \$1,200--\$2,800/month all-in for the pilot (data APIs + infra + LLM).

- Zero new technology --- every component is something Block, Calacanis,
  or open-source projects already ship today.

- Ships against the existing HTML demo Sam already built --- no frontend
  rewrite required.

**2. The Live Architecture**

Six tiers, each independently swappable. Top-down:

  ------------------------------------------------------------------
  **Tier**         **Component**    **Tech**
  ---------------- ---------------- --------------------------------
  **1. Frontend**  DeepIntel UI     Existing HTML/React/Tailwind
                                    file. Point fetch() calls at the
                                    real API. No rewrite.

  **2. API         REST endpoints   Vercel serverless functions.
  gateway**                         Auth via Supabase. Five
                                    endpoints (briefing, feed,
                                    alerts, search, feedback).

  **3. Reasoning   6-agent flow     Goose recipe orchestrating
  pipeline**                        Planner → Retriever → Reasoner →
                                    Reflector → Finalizer →
                                    Evaluator. Runs on a schedule +
                                    on-demand.

  **4. Source      10 MCP servers   One per source. Workflow-first
  agents**                          design (Block playbook). Each
                                    wraps a real-world API or
                                    scraper.

  **5. Storage**   Postgres + Redis Supabase Postgres for items,
                                    profiles, briefings, feedback.
                                    Upstash Redis for source-agent
                                    cache.

  **6.             Multi-agent      Agent-RBAC, sandboxed execution,
  Governance**     security wrapper semantic monitoring, two-step
                                    MCP review. Every agent
                                    read-only by default.
  ------------------------------------------------------------------

**3. Source Agent Catalog --- 10 live feeds**

Each Source Agent is one Goose extension wrapping one or more MCP
servers. The catalog below covers every category in the DeepIntel
prototype with a real, buyable data source, refresh cadence, monthly
cost, and the high-level MCP tools each exposes.

**3.1 Capital / M&A Agent**

Tracks competitor funding rounds, comparable-company valuations, M&A
activity in sports tech and sponsorship measurement. Critical for Steve
and the Series A narrative.

- **Primary source:** Crunchbase Pro API (\$299/mo) or Crunchbase
  Enterprise. Real-time funding round data, comparable companies,
  valuation signals.

- **Secondary:** SEC EDGAR (free) for public-company filings.
  Newsapi.org (\$449/mo Business tier) for press-release coverage.

- **Refresh cadence:** Hourly during market hours; daily otherwise.

- **MCP tools exposed:** get_recent_funding_rounds(category, since),
  get_company_funding_history(name),
  find_comparable_valuations(criteria), get_ma_activity(industry).

- **Monthly cost:** \$300--750.

**3.2 Client News Agent (per anchor client)**

Six instances, one per anchor sponsor: Wells Fargo, Prudential, AAA,
AWS, HSBC, UnitedHealth. Watches earnings, exec changes, marketing
pivots, sponsorship strategy moves.

- **Primary source:** Newsapi.org or NewsCatcher (\$300/mo) ---
  keyword + entity search per client.

- **Secondary:** Google News RSS (free, rate-limited), official press
  rooms (RSS), SEC EDGAR for earnings, Bloomberg via API (\$\$).

- **Refresh cadence:** Every 15 minutes during US business hours.

- **MCP tools exposed:** get_client_news(client, since),
  get_client_earnings_signals(client, quarter),
  get_client_exec_changes(client), summarize_client_quarter(client).

- **Monthly cost:** \$300--500 covers all six clients via shared API.

**3.3 Sponsorship Deals Agent**

New deals, renewals, category openings (the gold of sales prospecting).

- **Primary source:** IEG Sponsorship Report database (paid,
  \~\$1,200/yr standard, \$\$ for API access). The category leader.

- **Secondary:** Sports Business Journal subscription with custom
  scraping (TOS-permitted summarization), Sportico, Front Office Sports
  RSS.

- **Refresh cadence:** Daily.

- **MCP tools exposed:** get_recent_deals_in_segment(segment),
  get_sponsor_renewals(window), find_brands_entering_category(category),
  find_open_categories(property).

- **Monthly cost:** \$100--500 depending on IEG access.

**3.4 Competitor Intel Agent**

Watches Kantar Sport, Relo Metrics, Hookit, Blinkfire, GumGum,
TwelveLabs, Genius Sports. Funding, product launches, executive hires.

- **Primary source:** Newsapi.org per-company watchlist + Crunchbase for
  funding events.

- **Secondary:** Product Hunt API (free) for launches, BuiltWith for
  tech-stack changes, LinkedIn Sales Nav for hires (within TOS).

- **Refresh cadence:** Hourly.

- **MCP tools exposed:** get_competitor_moves(competitor),
  get_competitor_funding(window),
  get_competitor_product_releases(window),
  find_competitor_hires(role_pattern).

- **Monthly cost:** \$100--300 (shared with Capital agent).

**3.5 Property / League Agent**

PGA, NCAA, NBA, WNBA, NFL, MLB, MLS --- media-rights changes, broadcast
deal news, schedule shifts, NIL policy.

- **Primary source:** League PR feeds (RSS, free), The Athletic RSS,
  Sports Business Journal subscription.

- **Secondary:** Reddit (free API) --- r/sportsbiz, r/CFB, league
  subreddits, Twitter/X for live signal (\$100/mo basic API).

- **Refresh cadence:** Hourly.

- **MCP tools exposed:** get_property_changes(property),
  get_media_rights_news(property), get_nil_policy_updates(jurisdiction),
  get_schedule_changes(property).

- **Monthly cost:** \$100--250.

**3.6 NIL / Athletes Agent**

Athlete movements, NIL deals, transfer portal --- directly tied to
Steve\'s Transaction Report podcast domain.

- **Primary source:** On3 NIL deal database (paid, \~\$300/mo),
  Opendorse data (paid).

- **Secondary:** Twitter/X athlete watchlist (paid API), 247Sports for
  transfer-portal coverage, ESPN feeds.

- **Refresh cadence:** Hourly.

- **MCP tools exposed:** get_nil_deals(window),
  get_athlete_endorsement_changes(athlete),
  get_collegiate_transfers(window),
  get_top_athletes_by_brand_value(category).

- **Monthly cost:** \$300--600.

**3.7 Regulatory / Legal Agent**

FTC, FCC, state NIL legislation, sports betting laws, ad-disclosure
rulings.

- **Primary source:** Federal Register API (free), FTC press release RSS
  (free), Congress.gov API (free).

- **Secondary:** LegiScan API for state legislation tracking
  (\$50--200/mo), Politico Pro for compliance signals (paid).

- **Refresh cadence:** Twice daily.

- **MCP tools exposed:** get_recent_rulings(category),
  get_state_law_changes(state, topic),
  get_ad_compliance_updates(window), get_pending_legislation(topic).

- **Monthly cost:** \$0--200.

**3.8 Social Sentiment Agent**

X/Twitter, LinkedIn, Reddit, TikTok --- sentiment, viral moments,
brand-safety incidents.

- **Primary source:** Twitter/X API Basic (\$100/mo) or Pro (\$5,000/mo
  for Pro stream access).

- **Secondary:** Reddit API (free with limits), LinkedIn (limited public
  access), Brandwatch enterprise (\$\$\$ if budget allows).

- **Refresh cadence:** Every 5 minutes during business hours.

- **MCP tools exposed:** get_sponsor_sentiment(sponsor, window),
  detect_brand_safety_incident(brand),
  get_viral_property_moments(property), get_athlete_buzz(athlete).

- **Monthly cost:** \$100--500.

**3.9 Brand Safety / Deepfake Agent**

Monitors for deepfakes / NIL likeness leaks involving athletes tied to a
SportsBiz property. Wraps SecureAI.

- **Primary source:** SecureAI internal pipeline (already built ---
  LAA-Net + CLIP + diffusion-aware ensemble + Solana provenance).

- **Secondary:** News API for brand-mention monitoring, TikTok scraper
  (proceed carefully on TOS), YouTube Data API.

- **Refresh cadence:** Continuous (event-driven).

- **MCP tools exposed:** scan_for_deepfake_likeness(athlete),
  get_nil_breach_alerts(window), score_provenance_risk(content_url),
  log_incident_to_solana(incident).

- **Monthly cost:** \$50--200 (mostly internal compute).

**3.10 Internal Signals Agent**

Pulls from SportsBiz internal MCPs --- AssetROI metrics, DeepChat
conversations, support tickets, sponsor health scores. The most
strategically important agent because it\'s data nobody else has.

- **Primary source:** AssetROI database (internal Postgres /
  Databricks), DeepChat conversation logs, HubSpot CRM, internal Sentry
  / monitoring.

- **Refresh cadence:** Continuous (sub-minute).

- **MCP tools exposed:** get_anomalies_for_account(account),
  get_recent_internal_escalations(window), get_dwell_time_drift(account,
  baseline_window), get_account_health_score(account),
  get_sla_status(account).

- **Monthly cost:** \$0 (uses existing infra).

**4. MCP Server Design Pattern (Block Playbook applied)**

Every Source Agent\'s MCP server follows Block\'s six published design
principles. Sample structure for one agent shown below; the same pattern
repeats.

**4.1 Workflow-first, not API-first**

Don\'t expose raw API endpoints. Expose high-level intelligence tools
that map to user workflows.

**Wrong:**

> GET /crunchbase/funding_rounds?company=GeniusSports
>
> GET /crunchbase/funding_rounds?company=Hookit
>
> GET /sec/filing?cik=\...
>
> (LLM has to chain 20 calls to answer one question)

**Right:**

> tool: get_recent_funding_rounds
>
> input: { category: \'sports-tech\', since: \'2026-04-01\' }
>
> output: structured markdown table with rounds, amounts,
>
> leads, valuations, comparable analysis

**4.2 Single risk level per tool**

Read-only or write. Never mix. Every Source Agent in DeepIntel exposes
only read-only tools --- no write paths exist. The only write surface in
the system is the Evaluator agent\'s profile-update path, which is gated
and auditable.

**4.3 Markdown over JSON**

Tools return Markdown by default. More token-efficient. Easier for the
Reasoner agent to parse. JSON only when downstream code consumption is
explicit.

**4.4 Tidy gold dataset**

Each MCP server denormalizes upstream data so the Reasoner doesn\'t have
to do joins. Pre-computed: severity score, recommended action template,
citations, related items.

**4.5 Two-step security review**

Every new MCP server passes: (a) engineering review (sound design,
follows the principles above), (b) security review (data classification,
access scoping, logging). The two-step gate is the same one Block uses
for its 100+ internal MCP servers.

**5. The 6-Agent Reasoning Pipeline (live)**

This is the Alstom 6-agent debugging assistant pattern, retargeted from
\"debug a rail incident\" to \"brief one human about their world.\" Runs
as a Goose recipe with sub-recipes per source.

**5.1 Per-briefing flow**

1.  Planner: reads the user\'s profile (role, named accounts, source
    weights, severity threshold). Decides which Source Agents to
    dispatch and what time window to cover.

2.  Retrievers (parallel): the relevant Source Agents fan out
    concurrently. Each pulls fresh signal via its MCP, applies hybrid
    (semantic + keyword) ranking against the user\'s watchlist, and
    returns its top-K most relevant items.

3.  Reasoner: synthesizes. Cross-references new external news against
    internal AssetROI and CRM signals (e.g., \"Wells Fargo Q3 marketing
    reallocation\" + \"Wells Fargo dwell-time dropped 23% last 4
    events\" = correlated story, higher severity, single recommended
    action).

4.  Reflector: hallucination + dedup pass. Verifies every claim against
    retrieved sources. Removes near-duplicates across feeds. Flags
    low-confidence items for re-retrieval (max 3 cycles).

5.  Finalizer: assembles the briefing. Formats per the user\'s preferred
    channel --- JSON for the API, Markdown for Slack/email, push payload
    for mobile.

6.  Evaluator (async): scores yesterday\'s briefing against today\'s
    actual user behavior (opens, dismisses, forwards, action-taken).
    Updates per-user source weights. Writes deltas back to the profile
    YAML.

**5.2 Cadence**

- **Daily morning briefing:** scheduled at user\'s preferred time
  (default 7:00 AM local).

- **Real-time pushes:** triggered when an incoming item exceeds the
  user\'s severity threshold (Reflector decides).

- **On-demand queries:** the Ask tab --- same pipeline, single-shot,
  return in \<10 seconds.

- **Weekly profile update:** Sunday night Evaluator batch.

**6. Per-Person Profile Schema**

Profiles are versioned YAML stored in Postgres. Each user has one. The
Evaluator updates them weekly. Edit access is governed (Steve, Jason,
and the user can edit; nobody else).

Sample profile for Steve (CEO):

> user_id: steve
>
> name: Steve Feuerstein
>
> role: ceo
>
> accounts_owned:
>
> \- sportsbiz (full org)
>
> watchlists:
>
> competitors: \[genius_sports, kantar_sport, relo_metrics, twelvelabs\]
>
> comp_set: \[genius_sports, twelvelabs, hookit_pre_acquisition\]
>
> topics: \[series_a, sports_tech_M&A, NIL_economics, podcast_economy\]
>
> priority_topics:
>
> \- capital_markets
>
> \- competitive_moves
>
> \- account_health (top-tier client risk)
>
> source_weights:
>
> capital: 1.0
>
> competitor: 0.9
>
> client: 0.8
>
> internal: 0.85
>
> news: 0.4
>
> athlete: 0.6
>
> regulatory: 0.7
>
> safety: 0.7
>
> property: 0.5
>
> deals: 0.7
>
> cadence:
>
> morning_brief: 06:30 ET
>
> midday_refresh: 12:30 ET
>
> realtime_threshold: critical
>
> delivery_channels:
>
> \- slack_dm
>
> \- email
>
> \- web_dashboard
>
> \- mobile_push (critical only)
>
> learning_state:
>
> last_updated: 2026-05-01
>
> recent_dismisses: 4
>
> recent_opens: 23
>
> recent_forwards: 5

**7. Storage Layer**

Three primary stores: Postgres (durable state), Redis (cache), Object
storage (raw artifacts).

**7.1 Postgres schema**

> items \-- raw signals from source agents
>
> id, source, headline, summary, action, citations\[\],
>
> severity, time, persona_relevance\[\], tags\[\], deduped_from\[\]
>
> profiles \-- per-user YAML
>
> user_id, yaml_blob, updated_at, version_history\[\]
>
> briefings \-- daily assembled briefings
>
> user_id, date, top_three_ids\[\], section_ids\[\], delivered_at
>
> feedback \-- implicit + explicit signals
>
> user_id, item_id, action (open/dismiss/forward/save/thumbs),
>
> ts
>
> alerts \-- real-time pushes
>
> user_id, item_id, severity, channels\[\], pushed_at
>
> audit_log \-- every agent action, for governance
>
> agent_id, tool, args, result_hash, ts, security_flags

**7.2 Redis cache**

- Source agent results cached by (agent, query, window) --- TTL 15 min.

- LLM responses cached by prompt hash --- TTL 24 hr.

- User session state.

**7.3 Object storage**

- Supabase Storage for raw fetched HTML/JSON, broadcast clip references,
  deepfake detection inputs.

**8. API Surface (what the frontend talks to)**

Five endpoints. The existing HTML demo\'s data layer becomes calls to
these.

> GET /api/briefing/:userId/today
>
> -\> { top_three: \[\...\], sections: { source: \[\...\] },
> generated_at }
>
> GET /api/feed?source=&sort=&since=
>
> -\> { items: \[\...\], total }
>
> GET /api/alerts/:userId?since=
>
> -\> { alerts: \[\...\] }
>
> POST /api/search
>
> body: { user_id, query }
>
> -\> { results: \[\...\], reasoning_trace_id }
>
> POST /api/feedback
>
> body: { user_id, item_id, action, note? }
>
> -\> { ack: true }

All endpoints authenticated via Supabase JWT. Per-user RLS enforces that
one user\'s profile / feedback can never be read by another.

**9. Deployment Architecture**

  ------------------------------------------------------------------
  **Layer**        **Where it runs**
  ---------------- -------------------------------------------------
  **Frontend**     Vercel static hosting. The existing HTML deployed
                   at deepintel.sportsbiz.com.

  **API gateway**  Vercel serverless functions. Auth via Supabase.
                   Cold-start \<300 ms.

  **Goose          Self-hosted on a single Hetzner CCX23 (\$25/mo)
  orchestrator**   or AWS t4g.medium. Long-running daemon.
                   Auto-restart via systemd.

  **Source agent   Vercel Cron (free tier) for scheduled refreshes.
  runners**        Goose recipes triggered by Cron HTTP calls.
                   Real-time agents (sentiment, internal) run as
                   long-poll listeners on the Goose host.

  **Postgres +     Supabase Pro (\$25/mo). Free tier may cover pilot
  Auth**           but Pro for SLA + backups.

  **Redis cache**  Upstash Redis (\$10/mo). Or Hetzner-local Redis
                   if cost-sensitive.

  **Object         Supabase Storage (included).
  storage**        

  **Monitoring**   Sentry (\$26/mo team) for errors. OpenTelemetry
                   traces to Honeycomb (free tier). LangSmith
                   (\$39/mo) for LLM call tracing.

  **Secrets**      Supabase Vault for API keys + tokens. Per-source
                   service-account credentials. Multi-agent security
                   framework wrapper.
  ------------------------------------------------------------------

**10. The 4-Week Build Plan to Live Demo**

Each week ends with a tangible artifact. Demo to Steve and Jason at the
end of week 4.

**Week 1 --- Foundation + first 3 source agents**

- Stand up Supabase project. Apply schema. Provision Vercel project.

- Deploy Goose host on Hetzner. Wire OAuth/SSO.

- Build first 3 Source Agents as MCP servers: Sports News, Capital/M&A,
  Client News (Wells Fargo only).

- Point existing HTML demo\'s fetch calls at the new API. Mock data is
  replaced by real data for those 3 sources.

- **End-of-week artifact:** Steve receives one real morning briefing ---
  Wells Fargo news + capital comp set + sports business news. Plain
  Markdown to his inbox.

**Week 2 --- Reasoning pipeline + 4 more agents**

- Implement Planner / Retriever / Reasoner / Reflector sub-recipes.

- Add Sponsorship Deals, Competitor Intel, Property/League, Regulatory
  agents.

- Wire Internal Signals Agent against existing AssetROI database.

- Severity scoring + recommended action generation live.

- **End-of-week artifact:** Cross-referenced briefings --- \"Wells Fargo
  marketing reallocation\" pairs with \"Wells Fargo dwell-time anomaly\"
  automatically. Steve\'s briefing includes the action recommendation.

**Week 3 --- Personalization + remaining agents + alerts**

- Build the Evaluator agent. Wire feedback loop (opens, dismisses,
  forwards).

- Add NIL/Athletes, Social Sentiment, Brand Safety/Deepfake (SecureAI)
  agents.

- Build profiles for Steve, Dave, Sarah, Jason. Wire up real-time push
  for critical items.

- Authenticate the frontend via Supabase. Each user logs in and sees
  their personalized briefing.

- **End-of-week artifact:** Four real users (Steve, Dave,
  Sarah-equivalent, Jason) each receive distinctly different briefings
  every morning. Real-time alerts firing.

**Week 4 --- Polish + recipes + governance review**

- Polish UI: search results page, alert detail view, profile editor.

- Author the first 3 reusable recipes --- /weekly-sponsor-report,
  /new-opportunity-brief, /broadcast-audit --- accessible from the
  DeepIntel UI.

- Run the two-step MCP security review against every agent. Fix
  findings.

- Audit log and OpenTelemetry traces validated.

- Live demo to Steve and Jason.

- **End-of-week artifact:** Working production system. Steve and Jason
  use it every morning for two weeks before the next investor
  conversation. The Series A data room contains DeepIntel as a live
  capability, not a slide.

**11. Cost Model**

**11.1 One-time setup (week 1)**

- Engineering time: assume 1 engineer (you or a contractor) at \$0 if
  internal, \$15K if hired contractor for the 4 weeks.

- Supabase Pro signup, Vercel signup, Hetzner signup, API key
  provisioning: \~3 hours.

**11.2 Monthly recurring (steady state)**

  ---------------------------------------------------------------------------
  **Category**           **Monthly cost**     **Notes**
  ---------------------- -------------------- -------------------------------
  **Data feeds (10       \$700--2,200         Crunchbase, NewsAPI, IEG, On3,
  source agents)**                            Twitter/X, LegiScan. Mostly
                                              tier-priced; pilot can run
                                              lean.

  **LLM API spend**      \$300--1,500         Claude Sonnet 4.6 default.
                                              Reasoner does the heavy work.
                                              Reflector + Evaluator are
                                              lighter. Caching aggressive.

  **Infra (Vercel +      \$85--150            Pilot-grade. Scales linearly
  Supabase + Hetzner +                        with users.
  Upstash)**                                  

  **Monitoring (Sentry + \$65--150            Free tiers cover pilot; budget
  Honeycomb +                                 for production.
  LangSmith)**                                

  **Total (pilot)**      **\$1,150--4,000**   Most teams will land at the
                                              lower end. Plan for \$2,500/mo
                                              as a working assumption.
  ---------------------------------------------------------------------------

*Compared to the \$200K+/yr human-analyst-team cost of doing this
manually for one anchor sponsor: the entire DeepIntel system covers 4
anchor sponsors at \<15% the cost --- and the marginal cost of adding
sponsor 5+ is near zero.*

**12. Risks and Mitigations**

  -----------------------------------------------------------------
  **Risk**              **Mitigation**
  --------------------- -------------------------------------------
  **Data API rate       Aggressive caching + tier upgrades
  limits (NewsAPI,      budgeted. Per-source backoff. Multiple
  Twitter/X)**          providers per category for failover.

  **Paywalled sources   Pilot with cheaper alternatives (Front
  (IEG, Bloomberg,      Office Sports, Sportico, On3). Upgrade to
  Sports Business       paid tiers only after Steve approves the
  Journal)**            value.

  **Hallucinated        Reflector agent runs hallucination
  summaries / actions** detection on every Reasoner output.
                        Citations required on every briefing item.
                        Confidence scores surfaced to user.

  **Cost runaway (LLM   Per-user monthly LLM budget hard-capped.
  API)**                Real-time spend dashboard. Caching layer
                        hits \~70% on repeated queries.

  **Sponsor data        Per-sponsor MCP servers with strict OAuth
  leakage between       scoping. Postgres RLS. Goose\'s dynamic
  accounts**            context management only enables relevant
                        MCPs per query. Audit trail in
                        OpenTelemetry.

  **PocketOS-class      Multi-agent security framework wrapper:
  agent failure**       every Source Agent is read-only, every
                        write path passes through the Evaluator
                        with explicit human approval gates on the
                        first deployment month.

  **Source TOS          Use only API-permitted access patterns. RSS
  violations            feeds where APIs aren\'t available.
  (scraping)**          Document every data source in the audit
                        log.
  -----------------------------------------------------------------

**13. \"Live Demo\" --- what it actually means at each phase**

The word \"live\" gets ambiguous fast. Here\'s exactly what\'s real at
each milestone.

**Demo v1 (today): mock data prototype**

- Static HTML, hardcoded mock items, plausible scenarios.

- Purpose: prove the concept and the UX. Already shipped.

**Demo v2 (week 1): real data, single source-agent slice**

- Same HTML UI, but the items shown are real. Wells Fargo news,
  capital-markets news, sports-business-journal news --- actually pulled
  from APIs in real time.

- Purpose: prove the data layer works. Steve sees real news on Wells
  Fargo today, not mock news from yesterday.

**Demo v3 (week 2): cross-referenced reasoning live**

- Reasoner agent produces real recommended actions. \"Wells Fargo Q3
  earnings reallocate marketing budget\" gets paired with \"Wells Fargo
  AssetROI dwell-time dropped 23% last 4 events\" automatically.
  Severity correctly scored.

- Purpose: prove the cross-referencing intelligence. This is where the
  system stops feeling like a news aggregator and starts feeling like an
  analyst.

**Demo v4 (week 3): four-persona personalization live**

- Steve, Dave, Sarah-equivalent, Jason each get materially different
  briefings against the same source data. Real-time alerts firing on
  critical items.

- Purpose: prove the personalization layer. The same source corpus
  produces four genuinely useful briefings for four different roles.

**Demo v5 (week 4): production-ready**

- Auth, RBAC, audit log, monitoring, recipes, two-step MCP security
  review complete.

- Purpose: this is the version Steve and Jason use every morning. The
  version that goes in the Series A data room.

**14. The Strategic Position**

Two weeks ago this was a slide deck. Today it\'s a clickable prototype.
Four weeks from today it\'s a production system Steve and Jason use
every morning.

> *The architecture is open. The path is documented. The cost is
> bounded. Steve already loved the prototype. Jason\'s six-pillar Center
> of Excellence v0.1 plan was waiting for exactly this kind of concrete
> deliverable. Building it is the most leveraged thing the AI Center of
> Excellence can ship in its first 90 days.*

This spec is the contract. Everything in it is buildable using
technology that already exists, on a stack the broader industry has
already validated, at a cost that\'s a rounding error against the value
it produces.

Late-May 2026 update

Substantial scope expansion since the previous spec snapshot. Summarized
below; see DeepIntel_Progress_Addendum.docx for the PR-by-PR log.

New tables (migrations 0005, 0006, 0008, 0009, 0011)

accounts, account_people, crm_links, item_account_links,
item_owner_recommendations, deals, deal_tasks, reminder_events,
owner_overrides. Plus the migration 0010_rls_policies.sql adding
profiles.auth_user_id and enabling RLS on all 14 public tables.

New API routes

GET /api/items/:id/sales-context --- per-item account chips +
recommended owner. POST /api/admin/resolve-accounts --- backfill the
resolver across N days of items. GET /api/admin/owner-overrides --- list
every learned override. POST /api/deals/upsert --- admin manual deal
entry. POST /api/deals/:id/generate-renewal-task --- admin force-create.
POST /api/tasks/:id/mark-followup --- demo-cookie gated, resets
escalation. GET /api/deals/maintenance/dashboard --- three-panel
aggregator for the DEAL OPS UI. POST /api/cron/deals-maintenance ---
daily NDJSON-streaming cron at 09:00 UTC.

Source agent count

7 source agents now (was 6): Google News, SEC EDGAR, Federal Register,
Reddit, HackerNews, PR Newswire, sports_tech_investments. The new
investment agent fans into Crunchbase News, SportTechie, and seven
Google News RSS queries.

New source_category

\"investment\" added to the SourceCategory enum --- sports-tech VC, M&A,
valuations. Distinguished in the SYSTEM_PROMPT from the existing
\"capital\" category which now scopes to anchor sponsor IPO/SPAC and
adjacent-industry M&A.

New UI surfaces

Account chips on every card. \"RECOMMENDED FOR X\" gold badge with
click-to-correct popover (emerald variant for override-sourced). DEAL
OPS tab with Upcoming Renewals / Overdue Follow-ups / Escalations
panels. SPORTS TECH INVESTMENTS filter chip on Team Feed. Hidden audit
channels: Bearer-gated admin route lists learned overrides.

Security posture

RLS enabled on all 14 public tables. Service-role-only by default. Anon
and authenticated roles denied at the DB layer. profiles.auth_user_id
column ready for B4b\'s Supabase Auth wire-up. Function-level grants on
the record_owner_override RPC restricted to service_role with
security-definer + pinned search_path.
