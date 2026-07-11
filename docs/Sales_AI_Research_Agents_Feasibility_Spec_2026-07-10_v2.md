# Sales AI Research Agents: Source-by-Source Feasibility Spec (v2)

**Prepared:** July 10, 2026 (revised later the same day to reflect the completed DeepIntel hardening sprint; see the implementation notes). Turns the "Sales AI Research Agents _ Sources" list (including its cost and access classifications) into a concrete build plan. Every feed verdict below was verified by live fetch on July 10, 2026, not assumed; where a source could not be verified from this environment, that is stated.

**Readiness note:** the Lane A ingestion preconditions this spec depends on (from the July 4 assessment) are now closed. DeepIntel's entity graph, the Order 6 decision-maker and warm-path layer, and Activation and Ambush v1 are all live in production and seeded with real data, so the destination the research agents feed is production-ready, not prospective.

## How this connects to the Sales and Marketing Agent

The research agents are the acquisition layer. Whatever lane produces the monitoring output, the destination is the same: a digest document that lands in the sales agent's inbox (today the manual Sales Agent Inbox bridge; once the email connector is wired, forwarded to the dedicated sales-agent@ mailbox per the agent-mailbox design in the AWS controls assessment). The Quick agent cites the digest like any other source, so sponsorship news appears in the pipeline brief next to call notes, fully sourced. Monitoring never writes to anything; it only produces documents.

A second free channel falls out of the mailbox design: several of these outlets publish free daily newsletters (Front Office Sports most notably). Subscribing the sales-agent@ mailbox to those newsletters, once it exists, delivers curated industry coverage directly into the agent's input stream with zero engineering.

## The three lanes

**Lane A: DeepIntel source agents (continuous monitoring).** DeepIntel's existing pattern: a small fetcher per source returning normalized items, deduplicated by external id, scored by the Reasoner (severity, category, persona routing), run through the sponsorship resolver into the brands/properties/sponsorships entity graph, refreshed on the existing four-hour cron. Adding a source is one fetcher file; everything downstream is free. This lane owns every source with a working RSS feed or a stable crawlable index, and it runs entirely on free, public tiers.

**Lane B: Quick scheduled research (verify in the enterprise account).** Quick's research capability plus scheduled agents with review-then-execute may cover the JS-rendered sources that simple fetchers cannot read. Before committing anything to this lane, verify in the enterprise account: whether research can be pinned to a specific URL list, whether it renders JS-walled pages, whether output can be scheduled into a document, and what it costs per run. Until verified, treat this lane as unproven.

**Lane C: licensed data (leadership decision, not engineering).** Per the source list's own classifications: Sports Business Journal (paid), SponsorUnited (paid, enterprise SaaS), and Sportcal (paid platform) are subscription products, with SportsPro+, Sportico premium, and The Sponsor membership as optional deeper tiers. The target-universe list already leans on SponsorUnited and SBJ figures, so the data value is proven. The decision for Ryan and Dave: which subscriptions to buy, then ingest legitimately (account-based access, exports, or API if offered). No scraping of paywalled or JS-walled commercial products in any lane. Important framing: monitoring does not wait on this decision; the free tiers below cover awareness today, and licenses upgrade awareness into deal-level data.

On-demand deep dives (prospect-specific research prompt packs, like the FIFA ambush pack) remain a separate tool and are out of scope here.

## Trade publications: verified verdicts

| Source | Access (per source list) | Verified status (7/10) | Lane | Method |
|---|---|---|---|---|
| PR Newswire | Free | RSS program confirmed; already wired into DeepIntel with sponsorship-keyword detection | A (live) | Keep existing agent |
| GlobeNewswire | Free | RSS-ready: dedicated Sports subject feed returned valid XML | A | New fetcher on the Sports subject feed |
| Business Wire | Free | No public RSS without a journalist account, but the sports industry newsroom is a dense, dated, crawlable HTML index (paginated, sponsorship-heavy) | A | HTML index fetcher; optionally register a journalist/PressPass account for proper feeds |
| Sportico | Freemium | RSS-ready (standard WordPress feed); breaking news free | A | New fetcher; free tier suffices for monitoring |
| Front Office Sports | Mostly free | RSS-ready (standard WordPress feed); free daily newsletter | A | New fetcher; also subscribe sales-agent@ to the newsletter |
| SportsPro | Freemium | RSS-ready; note domain moved to sportspro.com | A | New fetcher on sportspro.com/feed; SportsPro+ optional later |
| SportsTravel | Free | RSS-ready (standard WordPress feed) | A | New fetcher |
| Sportcal | Paid platform | RSS-ready with free headlines and a dedicated sponsorship vertical (high deal density); article bodies partly Premium-gated | A + C | New fetcher for headlines now; GlobalData subscription decision for full intelligence |
| Sports Business Journal | Paid | Unverifiable from this environment (fetch blocklist) | C + proxy | Subscription decision; meanwhile Google News query proxy for headlines |
| SponsorUnited | Paid (enterprise SaaS) | JS-rendered site, no public feed found | C | License decision; their public X posts already inform the target universe |
| The Sponsor | Freemium | JS single-page app, no working feed found despite free content | B or newsletter | Candidate for Quick research if Lane B verifies; check for a newsletter to subscribe the agent mailbox instead |

## Leagues and organizations: verified verdicts

| Source | Verified status (7/10) | Lane | Method |
|---|---|---|---|
| NBA | RSS-ready: pr.nba.com/feed returned valid XML; best league comms feed found | A | New fetcher; genuine PR content |
| MLB | News RSS valid (mlb.com/feeds/news/rss.xml); actual press-release page is JS-walled; feed showed a freshness lag | A | New fetcher on the news feed; accept editorial framing |
| Formula 1 | RSS-ready (formula1.com/en/latest/all.xml); items lack publish dates in the feed | A | New fetcher; derive dates from article pages or fetch time |
| USOPC | Crawlable press-release index with real official-partner announcements (JPMorganChase Team USA/LA28 in view) | A | HTML index fetcher; strongest org PR page verified |
| NFL | nfl.com/news is a clean crawlable list; nflcommunications.com serves stale content to simple fetchers | A | HTML index fetcher on nfl.com/news; treat comms site as unreliable |
| MLS | mlssoccer.com/news crawlable (editorial); official-partners page static | A | HTML index fetcher; partnership page re-checked on each run for roster changes |
| PGA TOUR | pgatour.com/news crawlable (editorial, noisy); real media newsroom is credentialed | A (filtered) | HTML fetcher with sponsorship keyword gate; consider media credential later |
| NASCAR | No working public RSS (feed redirects to homepage); news pages expose dated article URLs | A (filtered) | HTML fetcher with keyword gate |
| NCAA | ncaa.org/news crawlable but low density server-side | A (low priority) | HTML fetcher or fold into Google News queries |
| NHL | Media portal is login-gated; public news page JS-walled | B or credential | Candidate for Quick research; or request media access |
| FIFA | Media-releases page exists but is JS-rendered end to end | B | Candidate for Quick research; relevant to the ambush-marketing work, so worth solving |

Cross-cutting cheap win: extend DeepIntel's existing Google News agent with per-league and per-organization queries ("<league> sponsorship announcement", "<league> official partner"). This provides baseline coverage of every league above, including the JS-walled ones, at near-zero cost, and proxies SBJ and other paywalled outlets at headline level.

## Build order by leverage

1. **RSS tier (drop-in, all free):** GlobeNewswire Sports, Sportico, Front Office Sports, SportsPro, SportsTravel, Sportcal headlines, NBA PR, MLB news, F1. Nine fetchers against the proven pattern, each small; the sponsorship resolver and entity graph do the rest.
2. **Google News query expansion:** per-league and per-organization queries added to the existing agent. Covers the gaps immediately, including SBJ headlines.
3. **Newsletter subscriptions into sales-agent@:** once the mailbox exists, subscribe it to the free newsletters (Front Office Sports first; check The Sponsor). Zero engineering, immediate curated input.
4. **Crawlable HTML tier:** Business Wire sports index, USOPC press releases, NFL news, MLS news, PGA TOUR and NASCAR with keyword gates. Slightly more work per source (HTML parsing instead of XML), same downstream flow.
5. **Lane B verification:** test Quick research in the enterprise account against the JS-walled set (FIFA, NHL, The Sponsor, SponsorUnited newsroom, MLB press releases). Adopt for whatever it genuinely renders; drop or defer the rest.
6. **Lane C decision:** put the subscription question to Ryan and Dave: SBJ and SponsorUnited as the primary asks, Sportcal/GlobalData as the sponsorship-data sleeper, SportsPro+ and Sportico premium as optional depth. Framing: the target universe already cites SBJ and SponsorUnited figures; licensed access upgrades headline awareness into deal-level data.

## DeepIntel implementation notes (Lane A)

- A new source agent needs: the fetch endpoint, an external id scheme for dedup, a source category mapping, and any ingest-time keyword gate. The existing seven agents are the templates; the sports-tech agent's sports-plus-money keyword filter is the model for noisy editorial sources (PGA TOUR, NASCAR, MLS).
- Everything downstream rides along free: Reasoner scoring, account resolution, owner recommendation, sponsorship-event resolution into the entity graph, morning briefs, and the Ask retrieval surface.
- Preconditions before scaling ingestion: the July 4 assessment named three (fix the fail-open CRON_SECRET pattern; set a real SEC EDGAR user-agent contact; merge the tests-and-CI and staleness-banner pull requests). **All three are now done** (the hardening sprint merged July 7; the one residual step is confirming CRON_SECRET is set in the production environment and redeploying so the scheduled crons run under the now fail-closed gate). Lane A is therefore unblocked to start. New fetchers should still set honest user-agent strings and respect robots directives; no fetching behind logins or paywalls in this lane, ever.
- Volume control: the Reasoner caps 30 scored items per run. Adding roughly 15 new sources will hit that cap; either raise it with cost eyes open, add per-source item caps, or tier sources by priority within the cron.
- Digest export: the daily sales-intel digest (top items by severity for sales personas, new sponsorship detections, upcoming renewals) is the Lane A output that feeds the sales agent. This is the Path 2 endpoint from the DeepIntel integration assessment and becomes the first mail into sales-agent@ once the connector is wired.

## Lane B verification checklist (run once in the enterprise account)

- Can a scheduled Quick research task be pinned to an explicit URL list rather than open web search?
- Does it render JS-walled pages (test against inside.fifa.com media releases)?
- Can its output be delivered as a document on a schedule with review-then-execute intact?
- What does a run cost, and how does it appear in Mission Control?

## Open questions

- Ryan and Dave: the Lane C subscription set (SBJ, SponsorUnited, Sportcal, optional premium tiers), and who owns those vendor relationships.
- Sanjeev: the sales-agent@ mailbox creation (already in the AWS answers plan), the newsletter-subscription step once it exists, and whether DeepIntel's digest sender gets a service identity for it.
- DeepIntel ownership: the research agents make DeepIntel production infrastructure for the sales workflow, which strengthens the case for moving it off personal Vercel/Supabase under SportsBiz governance before the fetcher build starts.

