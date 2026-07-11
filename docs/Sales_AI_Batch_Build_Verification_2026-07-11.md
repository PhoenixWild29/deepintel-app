# Sales AI batch build verification — 2026-07-11

## 1. Deployment verification — BLOCKED, human action required

This is the first and only external blocker. No production claim in this report should be read as verified.

- Merge commit `e1e7adf` for PR #107 is on `origin/main`.
- The Vercel connector retry returned `{"teams":[]}`. A project lookup with team ID `team_yjIvJOGKRuw5SM8J2yaLLWuE` returned `{"error":"Failed to list projects."}`.
- Every stacked commit from PR #108 through PR #115 has a failing GitHub `Vercel` status whose target is the team invitation flow for GitHub user `sshamber1973` and team `phoenixwild29's projects`.
- Therefore no PR with a red Vercel status was self-merged. PRs #108–#115 remain open and sequentially stacked.
- No deployment ID, production health response, cron run ID, production digest ID, Team Feed spot-check, or production source-count baseline is available.
- `CRON_SECRET` was never retrieved, printed, logged, echoed, or committed. The cron was not called without authorized Vercel environment access.

Required human action: add/connect GitHub user `sshamber1973` to the Vercel team, then reconnect the Vercel integration. After the Vercel checks become green, merge PRs #108–#114 sequentially, apply migrations 0028–0031, configure a distinct `QUICK_ACTION_SERVICE_TOKEN`, deploy, and run the production verification checklist in section 8.

## 2. Batch pull requests

| PR | Status | Scope |
|---|---|---|
| [#107](https://github.com/PhoenixWild29/deepintel-app/pull/107) | Merged as `e1e7adf`; production unverified | Workstreams A1+A2+A5: nine RSS fetchers, Google News expansion, caps/tiers/source counts |
| [#108](https://github.com/PhoenixWild29/deepintel-app/pull/108) | Open; Vercel red | Workstream G file-output digest, audit retention, on-demand path, account-dossier Markdown export |
| [#109](https://github.com/PhoenixWild29/deepintel-app/pull/109) | Open; Vercel red | Workstreams A3+A4: seven robots-aware HTML index sources and SBJ Europe/CFP findings |
| [#110](https://github.com/PhoenixWild29/deepintel-app/pull/110) | Open; Vercel red | Workstream F: universe/venue prospect lanes, admin-reviewed venue reference, digest integration |
| [#111](https://github.com/PhoenixWild29/deepintel-app/pull/111) | Open; Vercel red | Workstream C parser-only: DigiDeck forwarded-alert text parser and engagement-signal storage |
| [#112](https://github.com/PhoenixWild29/deepintel-app/pull/112) | Open; Vercel red | Workstream H: human-curated public watchlist entry into People Admin review |
| [#113](https://github.com/PhoenixWild29/deepintel-app/pull/113) | Open; Vercel red | Read-only Quick Action API preparation with dedicated token, audits, citations, and OpenAPI |
| [#114](https://github.com/PhoenixWild29/deepintel-app/pull/114) | Open; Vercel red | Source chores: per-source fixtures, Google News volume trim, shared timeout, configurable UA contact |
| [#115](https://github.com/PhoenixWild29/deepintel-app/pull/115) | Open; Vercel red | Verification report and renderer-locked sample digest |

All PRs use conventional commit subjects and contain acceptance/verification details. The cumulative local verification on the report branch passed type-check, lint, 37 test files / 184 tests, and a production Next.js build. This is local evidence, not a substitute for the required green GitHub/Vercel check.

## 3. Master Build Spec acceptance criteria

### Workstream A — new sources, caps, and source run log

| Acceptance criterion | Result | Evidence |
|---|---|---|
| Each new fetcher produces stable `external_id` values and deduplicates a re-run | PASS (local) | PR #107 `rss-tier.test.ts` and PR #109 `html-tier.test.ts`; fixture parse, repeated-ID dedup, and cap cases pass |
| Items appear in Team Feed with correct source chips | FAIL / production blocked | Cannot deploy or inspect Team Feed; required spot-check remains |
| Sponsorship items reach the resolver and create review-queue candidates | FAIL / production blocked | Existing resolver path was deliberately unchanged; production evidence is unavailable |
| Per-source caps are enforced and visible in run log | PASS (code/local), FAIL (production evidence) | `source-orchestration.ts` emits fetched/admitted/dropped/cap/tier/status; production cron summary unavailable |
| Unit tests per fetcher pass in CI | PASS (local), FAIL (CI gate) | 184 local tests pass; GitHub Vercel status is red, so the user-required green-CI condition is not met |
| A6 conduct rules | PASS (code/local) | Honest contact-bearing UA, robots check, fail-closed response policy, feed/index metadata only, no login/paywall/CAPTCHA/headless path |

### Workstream C — DigiDeck parser-only authorized slice

| Acceptance criterion | Result | Evidence |
|---|---|---|
| A test deck view parses and attaches to the right account on text processing | PASS (local) | PR #111: 12 parser tests plus route tests; exact company/domain matching, stable external ID, per-page dwell, ambiguity fail-closed |
| Hot-signal threshold produces a digest flag | FAIL / explicitly deferred | Dave's approved buy-signals document is required; no weights or scores were invented |
| Real DigiDeck format regression fixture | FAIL / human dependency | Synthetic formats are covered; a sanitized real fixture awaits Dave's forwarded alert |

### Workstream F — prospect retargeting and venue opportunities

| Acceptance criterion | Result | Evidence |
|---|---|---|
| Universe and hot-lead lanes use the existing generate-brief flow and oversight gate | PASS (local) | PR #110 adds investment/universe/hot-placeholder/venue lanes while reusing the existing eligibility/generation flow; no oversight changes |
| No fake hot scores | PASS | The hot lane is an explicit empty hook until Workstream D exists |
| Venue query is correct against seeded graph data for a real venue | PASS (local) | Wells Fargo Championship reference seed; test excludes current clients and ranks Tier 1 before Tier 3 |
| Venue opportunities surface in digest and prospect picker | PASS (local), production unverified | Renderer/query and UI filter are covered; deployment blocked |

### Workstream G — file-output digest and dossier

| Acceptance criterion | Result | Evidence |
|---|---|---|
| Digest generates on schedule | PASS (code/local), FAIL (production evidence) | Existing refresh cron calls retained scheduled generation; production run unavailable |
| All five sections render with source and date on every item line | PASS (local) | Renderer tests and committed contract sample cover top items, sponsorships, hot placeholder, renewals, venues |
| Hot leads remain `pending buy-signals document` | PASS | No score or ranking is fabricated |
| One copy is retained per run for audit | PASS (code/local) | Migration 0028 and scheduled/on-demand persistence; scheduled daily idempotency |
| On-demand file output exists and no send path exists | PASS | CRON-secret-protected Markdown endpoint; no mailbox/email implementation |
| Forwarded email and meeting transcript reach the input set | FAIL / human dependency | `sales-agent@` mailbox and Quick connector await Sanjeev; explicitly out of scope |
| Account dossier export is Markdown under 10k with provenance | PASS (local) | PR #108 tests length, demo markers, person source/review date, and authenticated endpoint |

### Workstream H — compliant curated watchlist

| Acceptance criterion | Result | Evidence |
|---|---|---|
| Human entry reaches People Admin review with provenance | PASS (local) | PR #112: exact account match, public HTTP(S) URL, activity date/note, pending queue row, deterministic dedup |
| No automated LinkedIn access | PASS | Static/source review: no LinkedIn fetch, scraper, session, browser, or automation path |
| Comparison memo contains evidence after several cycles | FAIL / pending pilot data | Template exists; HubSpot is also blocked and no human review cycles have occurred |

### Quick Action API — workflow section 5

| Requirement | Result | Evidence |
|---|---|---|
| Five read-only operations | PASS (local) | `ask`, `get-account-portfolio`, `get-people`, `get-renewals`, `get-comms-history`; GET only |
| Dedicated fail-closed service token, distinct from cron | PASS (local) | Missing/short/wrong/reused token tests; authorized responses fail closed if audit storage fails |
| Every call audit-logged without raw query values | PASS (local) | Request ID/query hash/status/duration/result hash; unauthorized and invalid actions covered |
| Citation-ready source names and dates | PASS (local) | Record and citation contract tests |
| OpenAPI published; no Quick wiring | PASS | `docs/openapi/deepintel-quick-actions.openapi.yaml`; governance/wiring remains human-gated |

### Chore batch

| Requirement | Result | Evidence |
|---|---|---|
| One source-specific fixture for all nine RSS fetchers | PASS with anomaly | Nine files and nine parser tests. Seven were direct live captures; SportsTravel and MLB were official-index metadata fallbacks because direct feeds returned 403 on 7/11 |
| Google News volume closer to cap 5 | PASS (local) | 12 queries/run, one item/query, maximum 10 raw results; all 26 expansion queries rotate across bounded runs |
| Shared Google News timeout | PASS | Uses `SOURCE_TIMEOUT_MS` |
| Configurable honest UA contact | PASS | `SOURCE_CONTACT_EMAIL`; existing address remains default; malformed/header-injection input falls back safely |

## 4. A4 findings

- **SBJ Europe:** no separate current public property or legitimate public feed was found. European/global coverage is on the main subscription-oriented Sports Business Journal property. No direct fetcher was added; Google News headline proxies remain, and licensing is the legitimate depth path.
- **College Football Playoff:** the official domain has public individual releases and a sponsor page, but the archive list is a JavaScript shell backed by `/services/archives.ashx/stories`. Robots explicitly disallows `/services/` and declares a 30-second crawl delay. No service call or browser evasion was added; Google News queries remain until an allowed server-rendered index/feed exists.
- Detailed finding: `docs/A4_Source_Findings_2026-07-11.md` in PR #109.

## 5. Expected per-source table; latest production values unavailable

The columns requested from the latest cron run are shown below. Runtime values are `UNAVAILABLE` because no authorized production cron could be triggered. Caps and tiers are the committed registry values at PR #114.

| Source | fetched | admitted | dropped_by_cap | cap | priority_tier | status |
|---|---:|---:|---:|---:|---:|---|
| globe_newswire | — | — | — | 5 | 1 | UNAVAILABLE |
| sportcal | — | — | — | 3 | 1 | UNAVAILABLE |
| pr_newswire | — | — | — | 5 | 1 | UNAVAILABLE |
| nba_pr | — | — | — | 5 | 1 | UNAVAILABLE |
| sec_edgar | — | — | — | 5 | 1 | UNAVAILABLE |
| sports_business_journal | — | — | — | 3 | 1 | UNAVAILABLE |
| business_wire_sports | — | — | — | 5 | 1 | UNAVAILABLE |
| usopc | — | — | — | 3 | 1 | UNAVAILABLE |
| sportspro | — | — | — | 3 | 2 | UNAVAILABLE |
| sports_travel | — | — | — | 5 | 2 | UNAVAILABLE |
| front_office_sports | — | — | — | 3 | 2 | UNAVAILABLE |
| sportico | — | — | — | 3 | 2 | UNAVAILABLE |
| sports_tech_investments | — | — | — | 3 | 2 | UNAVAILABLE |
| federal_register | — | — | — | 3 | 2 | UNAVAILABLE |
| bloomberg_sports | — | — | — | 3 | 2 | UNAVAILABLE |
| nfl_news | — | — | — | 3 | 2 | UNAVAILABLE |
| mls_news | — | — | — | 4 | 2 | UNAVAILABLE |
| pga_tour_news | — | — | — | 3 | 2 | UNAVAILABLE |
| nascar_news | — | — | — | 3 | 2 | UNAVAILABLE |
| **google_news** | **—** | **—** | **—** | **5** | **3** | **UNAVAILABLE** |
| **mlb_news** | **—** | **—** | **—** | **3** | **3** | **UNAVAILABLE** |
| **formula_one** | **—** | **—** | **—** | **3** | **3** | **UNAVAILABLE** |
| **reddit** | **—** | **—** | **—** | **3** | **3** | **UNAVAILABLE** |
| **hackernews** | **—** | **—** | **—** | **3** | **3** | **UNAVAILABLE** |
| bleacher_report | — | — | — | 3 | 3 | UNAVAILABLE |
| espn | — | — | — | 3 | 3 | UNAVAILABLE |
| ncaa_news | — | — | — | 2 | 3 | UNAVAILABLE |

Tier-3 baseline explicitly requested: `google_news`, `mlb_news`, `formula_one`, `reddit`, and `hackernews` admissions are all unavailable. Run 1 after access restoration must be preserved as the starvation baseline; do not retry failed sources in a loop.

## 6. Artifacts

- Digest sample: `docs/samples/sales-intel-digest-2026-07-11.md`. It is renderer-contract output from synthetic fixtures and is explicitly not labeled as production evidence.
- Quick Action OpenAPI: `docs/openapi/deepintel-quick-actions.openapi.yaml` in PR #113.
- A4 research: `docs/A4_Source_Findings_2026-07-11.md` in PR #109.
- DigiDeck real-fixture status: `docs/DigiDeck_Parser_Fixture_Status_2026-07-11.md` in PR #111.
- Watchlist comparison template: `docs/Curated_Watchlist_Comparison_Memo_Template_2026-07-11.md` in PR #112.

## 7. Deferred, failed, or human-dependent items

1. **Vercel/GitHub identity connection:** blocks every deployment, production check, cron, migration, and merge after PR #107.
2. **HubSpot (Workstream B):** awaiting Jason's credentials/connector findings; not built.
3. **Hot scoring (Workstream D):** awaiting Dave's approved buy-signals document; no scores invented.
4. **Mailbox/email delivery:** awaiting Sanjeev's `sales-agent@`; no polling, mailbox, or send path built.
5. **Podcast (Workstream I):** depends on HubSpot; not built.
6. **DigiDeck real fixture/API question:** awaits Dave; parser uses synthetic fixtures only.
7. **Watchlist comparison evidence:** awaits several human review cycles and HubSpot comparison data.
8. **SportsTravel and MLB feed recapture:** both returned 403 from this runner on 7/11. No workaround was attempted; production must report their real statuses/errors once.
9. **Quick connector wiring/governance:** OpenAPI only; Quick-side setup remains human-gated.
10. **Auth/infrastructure migration:** explicitly excluded from this batch.

No LinkedIn automation, credentialed/paywall/CAPTCHA access, headless-browser evasion, email send, external post/write, auto-apply, Reasoner change, resolver change, or Quick-side connector wiring was added.

## 8. Production verification checklist after access restoration

1. Make PR #108's Vercel check green, merge it, wait for production, apply migration 0028, then repeat sequentially through PR #114 and migrations 0029–0031. Do not merge a red PR.
2. Record final deployment ID and commit SHA; verify `/api/health` returns 200.
3. Invoke `/api/cron/refresh-sources` exactly once using `Authorization: Bearer $CRON_SECRET`; never print the value.
4. Record cron run ID and the complete `source_counts` object. Report any `failed` source and its single error without a retry loop.
5. Call out admissions for `google_news`, `mlb_news`, `formula_one`, `reddit`, and `hackernews` as Run-1 starvation baseline.
6. Spot-check Team Feed chips for at least GlobeNewswire or Sportcal, Sportico or Front Office Sports, and NBA Communications; also spot-check at least one HTML-tier source.
7. Invoke the on-demand digest once, record digest ID/file name, confirm all five cited sections and retained audit row, and replace the local sample only if the production output is safe to publish.
8. Configure `QUICK_ACTION_SERVICE_TOKEN` as a new random value at least 32 characters long and distinct from `CRON_SECRET`; smoke-test one authorized GET and one unauthorized 401, confirming audit rows.
