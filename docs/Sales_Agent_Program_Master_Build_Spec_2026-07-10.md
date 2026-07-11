# AI Agents in Sales: Master Build Specification

**Prepared:** July 10, 2026, from the AI Agents in Sales Kickoff minutes (7/10, Ryan Kooser, Dave Whorton, Jason Sroka, Sam Shamber), Ryan's "Sales AI Research Agents / Sources" document (including cost classifications), the verified source-feasibility work of 7/10, and the current production state of DeepIntel and the SportsBiz Sales and Marketing Agent in the enterprise Quick workspace. This is the execution spec: every ask from the meeting is mapped to a workstream with scope, implementation detail, acceptance criteria, and owner. Build agents should treat each workstream as independently shippable and follow the build order in section 12.

## 1. Objective and architecture

**What Ryan and Dave asked for, in one paragraph:** aggregate sales signals from the sources they care about (trade press, league newsrooms, LinkedIn activity, HubSpot, DigiDeck engagement), turn them into prioritized revenue opportunities and hot leads, help manage and report on the pipeline as the selling team grows beyond three people, and free sellers to spend their time on revenue-generating client interactions. Delivery is evolutionary: iterate against use cases, never a one-time drop.

**Architecture (already standing, do not rebuild):**

- **DeepIntel** is the intelligence engine: 7 source agents on a 4-hour cron, Reasoner scoring (severity, category, persona routing), account resolver, sponsorship resolver feeding a brands/properties/sponsorships entity graph, a human-approved people and warm-path layer, Deal Ops renewal tracking, cited retrieval, and a Revenue Engine that drafts research briefs and outreach behind an oversight gate that blocks ungrounded claims. Tests and CI are live; admin/cron routes are fail-closed.
- **The SportsBiz Sales and Marketing Agent** (enterprise Quick workspace, sportsbiz-quick) is the daily working surface: pipeline brief, proposed updates, drafted outreach, review-then-execute, citations mandatory, smoke-tested 7/10.
- **The bridge between them** is documents: DeepIntel output lands in the Sales Agent Inbox today, and in the dedicated agent mailbox once created. The Quick agent cites the digest like any other source. Nothing in this program sends email, posts, or writes to any external system without a human approving the specific action.

New capabilities from this spec plug into that pipeline; none of them replace it.

## 2. Workstream A: new source agents in DeepIntel (Lane A)

Extend DeepIntel's acquisition layer with the sources from Ryan's list. Follow the existing source-agent pattern exactly: one fetcher per source returning normalized items (headline, url, summary/body excerpt, published_at, source_name, source_category, external_id), five-layer dedup on external_id, everything flowing into the existing Reasoner, account resolver, and sponsorship resolver untouched.

### A1. RSS tier (drop-in; all feeds verified live 7/10)

| Source | Feed endpoint | source_category | Notes for the fetcher |
|---|---|---|---|
| GlobeNewswire Sports | globenewswire.com RSS index, subject feed "38-Sports" (Atom variant available) | deals | Press releases; sponsorship keyword gate optional, density is manageable |
| Sportico | sportico.com/feed | sports news | Standard WordPress feed; free tier |
| Front Office Sports | frontofficesports.com/feed | sports news | Standard WordPress feed |
| SportsPro | sportspro.com/feed (domain moved from sportspromedia.com; follow the 301) | deals | Sponsorship-heavy editorial |
| SportsTravel | sportstravelmagazine.com/feed | property | Venue and event sponsorships |
| Sportcal | sportcal.com/feed | deals | Dedicated sponsorship vertical, high deal density; some bodies Premium-gated: ingest headline+summary only, never fetch gated bodies |
| NBA PR | pr.nba.com/feed | property | Genuine league comms; best league feed verified |
| MLB news | mlb.com/feeds/news/rss.xml | property | Editorial framing; feed showed freshness lag, tolerate stale lastBuildDate |
| Formula 1 | formula1.com/en/latest/all.xml | property | Items lack pubDate: stamp fetch time or derive from article page |

external_id scheme: feed GUID where present, else canonical URL hash, consistent with existing agents.

### A2. Google News query expansion (config change to the existing agent)

Add per-league and proxy queries to the existing Google News agent's query list: "<league> sponsorship announcement" and "<league> official partner" for NFL, NBA, MLB, NHL, MLS, PGA TOUR, NASCAR, Formula 1, USOPC/LA28, FIFA, NCAA, College Football Playoff; plus paywall-proxy queries for Sports Business Journal and SBJ Europe coverage (headline-level awareness while the license decision is open). Keep total query count within the agent's per-run budget; if it exceeds, rotate queries across runs.

### A3. HTML index tier (crawlable, verified 7/10; more work per source, same downstream)

| Source | Index URL | Method | Gate |
|---|---|---|---|
| Business Wire sports | businesswire.com/newsroom/industry/sports | Parse dated release list; paginated | None needed; already sponsorship-dense. Optionally register a journalist/PressPass account for a proper feed |
| USOPC | usopc.org/press-releases | Server-rendered dated PR list (~10 items; "Load More" is JS, first page suffices) | None; strongest org PR page verified (official-partner announcements) |
| NFL | nfl.com/news | Dated article list. Do NOT use nflcommunications.com (serves stale content to simple fetchers) | Sponsorship keyword gate |
| MLS | mlssoccer.com/news, plus re-check mlssoccer.com/about/official-partners each run and emit a diff item when the partner roster changes | Article list + partner-page diff | Keyword gate on news |
| PGA TOUR | pgatour.com/news | Dated article list, noisy (betting/fantasy) | Strict sponsorship keyword gate |
| NASCAR | nascar.com news pages (public /feed is dead: redirects to homepage) | Dated /news-media/YYYY/... URLs | Keyword gate |
| NCAA | ncaa.org/news | Low density; lowest priority, or cover via Google News queries only | Keyword gate |

The keyword gate pattern is the existing sports-plus-money filter from the investments agent, retargeted to a sponsorship vocabulary (sponsor, sponsorship, partner, partnership, naming rights, official, activation, renewal, deal).

### A4. New sources from the kickoff (verify first, then slot into a tier)

- **Sports Business Journal Europe:** verify what the property actually is today (SBJ's European/global coverage vs a separate domain) and whether any feed or crawlable index exists; expected outcome is paywalled like SBJ, in which case cover via the Google News proxy queries in A2 and fold into the Lane C license decision.
- **College Football Playoff domains:** verify collegefootballplayoff.com for a newsroom or feed; regardless, add CFP queries to A2 ("College Football Playoff sponsor", "CFP official partner"). CFP title and presenting sponsorships are exactly the deal shapes the resolver detects.

### A5. Volume and cost control (must ship in the same change as A1)

The Reasoner currently caps 30 scored items per run. Adding 9 to 15 sources will exceed it. Required: per-source per-run item caps (suggested: 5 for RSS press sources, 3 for gated editorial), a source priority tier so high-value sources (Sportcal, Business Wire, GlobeNewswire, USOPC) never starve behind noisy ones, and a decision knob for the global cap (raise with cost eyes open, or keep 30 and rely on tiers). Emit per-source ingest counts into the existing cron run-log so the staleness banner and health endpoint cover the new sources.

### A6. Conduct rules (hard constraints for all fetchers)

Honest user-agent with a real contact (pattern already fixed for SEC EDGAR); respect robots directives; no fetching behind logins, paywalls, or CAPTCHAs; headline/summary-only for partially gated sources; no headless-browser evasion of JS walls in this lane (JS-walled sources belong to Lane B or licensing).

**Acceptance criteria:** each new fetcher lands items with correct external_id dedup on a re-run; items appear in Team Feed with correct source chips; sponsorship items from new sources reach the resolver and produce review-queue candidates; per-source caps enforced and visible in the run log; unit tests per fetcher (parse fixture, dedup, cap) pass in CI.

## 3. Workstream B: HubSpot read-only ingestion (the pipeline system of record)

The meeting settled the system of record: HubSpot, with emails already BCC-tracked into it. Jason owns the connector investigation; this section is the spec his investigation feeds.

- **Access:** HubSpot private app token, read-only scopes only (deals read, contacts read, companies read, engagements/email-events read). No write scopes in phase 1, matching Jason's view-only recommendation.
- **What to ingest:** (1) Deals: pipeline, stage, amount, close date, owner, associated company, last-activity timestamp. (2) Engagement signals: email opens, clicks, and replies from tracked emails, meeting logs, notes, associated to company/contact. (3) Contacts on target-universe accounts (name, title, company association only; this is first-party CRM data, no external enrichment).
- **Where it lands:** a dedicated internal-signal ingestion path (new source_category "internal_crm"), mapped to canonical accounts via the existing account resolver. Deal rows sync into the existing deals/Deal Ops model, replacing demo-seeded rows account by account as real data arrives (demo rows retired only when a real counterpart lands, so Deal Ops never goes empty).
- **Cadence:** same 4-hour cron; HubSpot rate limits are generous at this scale (3 sellers).
- **Privacy boundary:** CRM data powers scoring and briefs; contact-level engagement detail appears only in internal deliverables, never in outreach drafts.
- **Explicitly out of scope for phase 1:** writing anything to HubSpot. Proposed pipeline updates remain human-applied. A governed write path is a later decision with its own approval design, mirroring the cockpit-write pattern.

**Acceptance criteria:** deals visible in Deal Ops with real stages and renewal targets; engagement events queryable per account; an account's "last touch" and "last inbound reply" computable; zero write scopes on the token (verifiable in HubSpot's app settings).

## 4. Workstream C: DigiDeck engagement ingestion

Dave's tool for investor decks and sponsorship proposals sends alerts when recipients view a deck and tracks per-page dwell time; he wants it as a trigger for sales action (the Rob Temple example: called after seeing him in the deck).

- **First: verify programmatic access.** Check whether DigiDeck (Sportsdigita) exposes an API, webhooks, or scheduled exports for engagement analytics; Dave can ask their account rep. Outcome determines path 1 (API/webhook ingestion) or path 2.
- **Path 2 (works day one, no API needed):** DigiDeck alert emails are forwarded (auto-forward rule) to the agent mailbox; a parser extracts recipient, deck, view time, and page-dwell details into engagement signals with source_category "digideck".
- **Signal semantics:** a deck view is a warm signal; repeated views or long dwell on pricing/valuation pages is a hot signal (thresholds tunable in Dave's buy-signals doc, Workstream E). Signals associate to the account via the recipient's company.
- **Note from the minutes:** DigiDeck's central-link model means decks update in place (pricing, AI-consulting slides); the ingestion should record which deck version generated the signal if the alert carries it.

**Acceptance criteria:** a test deck view produces a parsed engagement signal attached to the right account within one cron cycle (path 1) or upon forwarded-mail processing (path 2); hot-signal thresholding produces a flag visible in the daily digest.

## 5. Workstream D: hot-lead identification and scoring

The centerpiece ask: "identify which leads require follow-up" and surface "hot" sales leads from HubSpot and engagement data.

- **Inputs:** HubSpot engagement events (B), DigiDeck signals (C), external news signals already scored by the Reasoner (A), target-universe tier, and existing-relationship data (comms history, Deal Ops).
- **Scoring:** start deterministic and explainable, not ML: a weighted rule score per account combining recency-weighted engagement (opens, clicks, replies, deck views, dwell), news momentum (severity-weighted items in the window), tier weight from the target universe, and relationship state (silence-after-touch penalizes per the silence-as-data rule; open renewal windows boost). Every score renders with its contributing factors listed, because Ryan and Dave must be able to see WHY a lead is hot.
- **Grounding:** thresholds and factor weights live in Dave's buy-signals context document (Workstream E), versioned and approval-gated exactly like Strategy.md, so changing the definition of "hot" is a reviewed act, not a code edit.
- **Output surfaces:** a ranked hot-leads section in the daily digest (top 5 with factors and suggested next action), a Deal Ops flag, and availability to the Revenue Engine prospect picker (Workstream F).
- **Guardrail:** a hot flag never auto-triggers outreach; it queues a suggestion for a human.

**Acceptance criteria:** given fixture signals, scores are reproducible and factor breakdowns render; changing a weight requires a new approved version of the buy-signals doc; top-5 list appears in the digest with per-factor explanations.

## 6. Workstream E: the two grounding documents (human-authored, versioned)

1. **Product vision and use cases (Ryan and Dave, due Tuesday per the minutes):** the document the whole program keys from. Sam provides the template (separate deliverable) structured so each use case drops directly into agent prompts: the user, the trigger, the desired output, the data it needs, what "good" looks like, and what the agent must never do. Jason and Sam convert it into prompt updates for the Quick agent and configuration for DeepIntel.
2. **Buy-signals context document (Dave):** how Dave personally spots buy signals, captured as reviewable rules (example shape: "a reply within a day of a deck view is hot"; "a title change to CMO at a Tier 1 account is a reach-out trigger"). Stored and versioned under the Strategy Admin pattern: draft, review, approve, diff; the hot-lead scorer (D) reads only the approved version.

**Acceptance criteria:** both documents exist as versioned artifacts with an approval record; the scorer and the agent prompts cite the version they were built against.

## 7. Workstream F: Revenue Engine retargeting and venue opportunity mining

- **Prospect picker retargeting:** the "Pick a Prospect" surface currently draws only from investment-category signals. Retarget it to also draw from (1) hot-lead scores (D) and (2) the tiered target universe (already seeded in the entity graph), so Ryan picks from "accounts that matter now," not just funding news. Investment signals remain as one lane.
- **Venue "gravy money" query (Dave's ask):** a recurring entity-graph query: for each property SportsBiz has built or measured (venue/event list maintained as reference data), list brands with active sponsorships at that property that are not current SportsBiz clients, ranked by universe tier. Surface as a digest section and as a filter in the prospect picker. This is a pure query over data that already exists in the graph; the build cost is the venue-to-property mapping plus the query surface.
- **Later metrics (flagged in minutes, not phase 1):** time-to-close and outreach-effectiveness analytics, which require accumulated comms history plus HubSpot outcomes; note as a backlog item with its data dependencies.

**Acceptance criteria:** prospect picker shows a hot-leads lane and a universe lane with the same generate-brief flow and oversight gating; the venue query returns correct results against seeded graph data for at least one real venue.

## 8. Workstream G: agent mailbox and digest delivery

Decided in the meeting (and previously with AWS): a dedicated email address for the agent.

- **Sanjeev:** create the sales-agent@ mailbox as a Workspace service mailbox; confirm the Quick email connector attaches to it read-only; it appears in the admin connector view.
- **Inbound uses (curation as the input filter):** humans forward or CC sales material the agent should see ("AI-native" habit from Jason: CC the agent regularly); the mailbox is invited to meetings so transcripts flow; DigiDeck alerts auto-forward (C); free newsletters subscribed (Front Office Sports first; check The Sponsor for a newsletter, since its site is a JS shell).
- **Outbound (DeepIntel to the agent):** the daily sales-intel digest: top items by severity for sales personas, new sponsorship detections from the resolver, hot-lead top 5 with factors, renewal and overdue list from Deal Ops, venue-opportunity list. Implemented as a scheduled export (the Path 2 endpoint; CRON_SECRET is now fail-closed so the auth precondition is met) delivered as a document to the inbox bridge today and mailed to sales-agent@ once the mailbox exists.
- **The Quick agent's instructions already treat any inbox document as citable input; no agent changes needed to consume the digest.**

**Acceptance criteria:** digest generates on schedule with all five sections and source tags; a forwarded email and a meeting transcript both reach the agent's input set; send capability remains off everywhere.

## 9. Workstream H: LinkedIn people intelligence, the compliant implementation

**What was agreed in the meeting:** a pilot monitoring 10 LinkedIn profiles (then possibly ~50/week constrained) for sponsorship-relevant activity, because LinkedIn is a frequent venue for deal announcements.

**Constraint the build must respect:** automated scraping of LinkedIn violates its user agreement, and the minutes record the intent as avoiding bot detection; that is a legal, account-ban, and SOC 2 optics risk SportsBiz should not put in its pipeline. Dave himself noted in the meeting that HubSpot email tracking may be a more effective lead source than external scraping. The build agents must NOT implement an automated LinkedIn scraper.

**What to build instead (same outcome, defensible):**

1. **Curated-watchlist workflow (the pilot, reframed):** a watchlist of the 10 named profiles with an assigned human reviewer; on a regular pass, the reviewer skims the profiles in a normal browser and records notable activity (deal posts, title changes, sponsorship announcements) through a lightweight entry form or by forwarding to the agent mailbox with a template subject. Entries flow into the People Admin queue with source citation, exactly like the 45 existing verified decision-makers. Ten profiles is minutes per pass for a human, which is why the pilot size works without automation.
2. **HubSpot-first signals (Dave's own suggestion):** prioritize Workstream B engagement data as the primary hot-lead source; measure for a few cycles whether external profile monitoring adds anything HubSpot is not already showing.
3. **Public-web proxies:** deal announcements made on LinkedIn are almost always echoed by the trade press within a day; the A1/A2 sources catch the echo without touching LinkedIn.
4. **Licensed data (Lane C):** SponsorUnited's product is precisely decision-maker and deal intelligence; if the appetite for people monitoring is real, the license is the scalable answer, and it should be priced against the cost and risk of any homegrown alternative.

**Acceptance criteria:** watchlist entry-to-People-Admin flow works end to end with provenance; a comparison memo after a few cycles states what the watchlist caught that HubSpot and the press feeds did not, which is the evidence Ryan and Dave need for the 50-per-week expansion decision or for the license purchase instead.

## 10. Workstream I: podcast listener signal

From the minutes: the weekly podcast reaches about 3,000 recipients with remarkably low opt-out, and the data lives in HubSpot; Dave wants listeners analyzed as potential sales targets (and tasked the team with remembering to include this, which this section does).

- Ingest podcast engagement (list membership, opens/listens as tracked in HubSpot) as an engagement factor in the hot-lead scorer, weighted modestly (a loyal listener at a Tier 1 non-client account is a warm-intro candidate).
- Digest treatment: a periodic "listeners worth a look" list: accounts from the target universe with engaged podcast contacts and no active deal.

**Acceptance criteria:** podcast engagement appears as a named factor in at least one hot-lead score, and the listener list renders with account, tier, and engagement basis.

## 11. Workstream J: platform preconditions and governance

- **Real users:** re-point the demo personas at the actual team (Ryan and Dave as first-class personas with correct routing); replace pinned-password demo auth before anyone beyond Sam uses it routinely.
- **Infrastructure ownership:** DeepIntel currently runs on personal Vercel, Supabase, and API keys; this program makes it production infrastructure for the sales workflow, so plan the migration under SportsBiz accounts and governance (parallels the Quick account consolidation already done).
- **Ask semantic search:** one config step outstanding (OpenAI key into hosting env plus redeploy); do it before any demo that touches the Ask tab.
- **Cost visibility:** new sources and scoring add LLM calls; surface per-run token/cost telemetry (already captured per call) in the run log so growth is a decision, not a surprise.
- **Prioritization loop (Jason):** after the vision doc lands, hold the prioritization conversation from the minutes: highest impact, least implementation complexity first; this spec's build order is the starting proposal.

## 12. Build order by leverage (proposal)

1. A1 + A2 + A5 together: the RSS tier, query expansion, and volume controls (one PR-sized unit; unblocks everything downstream with real signal breadth).
2. G: digest export to the inbox bridge (makes all new signal visible to the Quick agent immediately); mailbox items proceed on Sanjeev's track in parallel.
3. B: HubSpot read-only ingestion (gated on Jason's connector findings; the single highest-value data source in the program).
4. C: DigiDeck path 2 (forwarded alerts) immediately after the mailbox exists; path 1 if the API check succeeds.
5. D + E: buy-signals doc, then the scorer that reads it.
6. F: prospect retargeting and the venue query.
7. A3 + A4: the HTML crawl tier and the two new-source verifications.
8. H pilot (curated watchlist) and I (podcast factor) alongside.
9. J items run continuously as governance tasks.

## 13. Dependencies on people (from the minutes)

| Owner | Item | Feeds |
|---|---|---|
| Ryan + Dave | Product vision and use-case document (due Tuesday per minutes) | E1, prompt updates, prioritization |
| Dave | Buy-signals context document | E2, D |
| Dave | DigiDeck API/export question to vendor; provide HubSpot AI-tools login for evaluation | C, B |
| Jason | HubSpot connector feasibility (view-only) | B |
| Sanjeev | sales-agent@ mailbox, read-only connector, admin visibility | G, C, H |
| Ryan | Source-list additions (SBJ Europe, College Football Playoff) | A4 |
| Ryan + Dave | Coordinate vision doc with Michael Robichaud | E1 |
| Ryan + Dave | Lane C license decisions (SponsorUnited, SBJ, Sportcal; SportsPro+/Sportico premium optional) | A, H |
| Sam + Jason | Convert vision doc into agent prompts; prompt-engineering support (Sam's standing offer from the meeting) | Quick agent, D |

## 14. Traceability: every meeting ask, mapped

| Ask from the minutes | Where it lands |
|---|---|
| Aggregate research sources (paid and free flagged) | A1 to A4, Lane C decision (13) |
| Programmatic access to gated content | A6 conduct rules: no; Lane B/Quick research for JS walls; licenses for paywalls |
| LinkedIn monitoring pilot (10 profiles, then ~50/week) | H, reframed compliant; expansion decision evidence built in |
| HubSpot as centralized sales-signal source; view-only connector | B |
| Emails already BCC-tracked in HubSpot as lead source | B (engagement events), D |
| DigiDeck view alerts and page-dwell as follow-up triggers | C, D |
| Buy signals are personal and non-standard; Dave documents his logic | E2, D grounding |
| Hot-lead identification | D |
| Pipeline transparency and leadership reporting as team grows | B + digest sections in G; Quick agent pipeline brief |
| Free sellers for revenue-generating interactions | The whole program; measured later via F backlog metrics |
| Sell to brands in venues already built ("gravy money") | F venue query |
| Time-to-close and outreach-effectiveness metrics (eventually) | F backlog with data dependencies |
| Dedicated agent email; CC the agent; invite to meetings | G |
| Podcast listener data as sales targets | I |
| Product vision doc by Tuesday; use cases drive prompts | E1, 13 |
| Iterative, evolving delivery; prioritization conversation | 11, 12 |
| Expand sources: SBJ Europe, College Football Playoff | A4 |

## 15. What this spec deliberately excludes

Automated LinkedIn scraping or any bot-detection evasion (H explains the compliant substitutes). Paywall circumvention or credentialed fetching of commercial products (licenses are the path). Any agent-initiated email sending, posting, or CRM writes (review-then-execute stands everywhere). Auto-application of proposed pipeline updates. Marketing-content generation, which the kickoff did not scope; it waits for the vision document.

