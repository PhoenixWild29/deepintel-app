# RIA Autonomy Operations Reference

This reference describes the autonomous DeepIntel digest, internal email delivery, focus sourcing, personas, and the read-only Action API used by Amazon Quick.

## Daily digest

The scheduled source refresh creates at most one `sales_intel_digests` row per UTC digest date. Every rendered bullet includes a source name and date. Empty sections state that they are empty instead of adding filler.

| Section key | Rendered heading | Input | Honest empty state |
| --- | --- | --- | --- |
| `briefing_narrative` | Briefing narrative | Dave's morning-brief generation over the ten highest-priority sales items in the same source window | `No new items in this window` when there is no narrative. A generation failure renders `Brief unavailable: see items below.` and counts as zero generated narratives. |
| `recommended_actions` | Top to Act On | Per-persona `ai_actions` from the top items, rendered with `FOR: PERSONA` routing | `No recommended actions in this window` |
| `top_items` | Top items by severity for sales personas | Up to ten source-window items, sorted by severity and publication time, that are relevant to Steve, Dave, Sarah, Ryan, or Michael | `No qualifying sales-persona items were found in the source window.` |
| `sponsorship_detections` | New sponsorship detections | Sponsorship-event rows from `resolver_review_queue` in the source window, with review status and the linked item's citation when available | `No new sponsorship detections were found in the source window.` |
| `buy_signals` | Buy signals | Independently detected public events from `buy_signals`, carrying signal type, resolved organization when identifiable, event, source, date, and a relevant passage for filing mentions | `No new buy signals in this window.` |
| `renewals` | Renewals due and overdue | Active deals with renewal targets in the next 200 days plus open deal tasks due on or before the digest date | `No renewals due or overdue were found.` |
| `hot_leads` | Hot leads | Buy signals with a resolved organization, grouped by organization and ordered by recency then signal-type severity | `No resolved-organization buy signals in this window.` |
| `venue_opportunities` | Venue opportunities | Reviewed venue opportunities from the entity graph | `No reviewed venue opportunities were found.` when the reader returns an empty set. `Venue opportunity data is unavailable.` when the section input is unavailable. |
| `ambush_radar` | Ambush radar | `ambush_signals` plus non-deleted `activation_signals` marked as ambush candidates, with confidence and review status | `No competitor or ambush signals in this window` |
| `focus_areas` | Focus areas | Source-window items recognized by a focus tag or mapped persona relevance | Each of `charlotte-market`, `college-athletics`, and `golf-premium` renders `No new items in this window` independently. |

### Demo-seed caveats

- Deal-book values retain the source label `DEMO-SEEDED: public knowledge, manual entry` when the deal notes identify a demo seed. They are not represented as verified CRM values.
- Ambush rows use the migration 0034 convention: `source_item_id` is null for seeded rows. The digest prefixes those rows with `[SEEDED DEMO DATA]`; the Action API emits `seeded_demo_data: true`.
- `activation_signals` currently has no seeded-detection path. The digest and Action API do not infer that an activation row is seeded. Consumers must treat its source label, review status, and citation as the available provenance.

## Digest email delivery

Email delivery runs only after the digest row has persisted. It sends the digest markdown as plain text and simple HTML with subject `DeepIntel Daily Digest YYYY-MM-DD`. The recipient comes only from `DIGEST_EMAIL_TO`, exactly one recipient is allowed, and there is no cc or bcc path.

### Vercel environment variables

| Variable | Required behavior |
| --- | --- |
| `RESEND_API_KEY` | Resend secret used only by the server-side delivery client. Never print or log it. |
| `DIGEST_EMAIL_TO` | Single-recipient allowlist value. Defaults to `pm-agent-sshamber@sportsbiz.com`. Commas, semicolons, newlines, invalid addresses, and multiple recipients are rejected. |
| `DIGEST_EMAIL_FROM` | Required sender address or `Display Name <address>` value accepted by the configured Resend account. Multiple senders are rejected. |
| `DIGEST_EMAIL_ENABLED` | Delivery gate. Defaults off and enables delivery only when its value is `true`, case-insensitive after trimming. |

No email is attempted when the gate is off. Scheduled digests reused for the same date are not sent again.

### Results and failure modes

- `delivered`: Resend accepted the message and the digest row was updated with `delivered_at`; `delivery_error` was cleared.
- `failed`: configuration, delivery, or audit-store setup failed. When the digest row can be reached, the fixed error code is stored in `delivery_error`. The cron and the already-persisted digest remain successful.
- `sent_unaudited`: Resend accepted the message, but updating `delivered_at` failed. The code then attempts to store `sent_but_delivery_audit_failed` in `delivery_error`. The email is not sent again inside that run.
- `disabled`: the gate is off. No delivery or delivery-status update is attempted.

A transient response, meaning HTTP 408, 425, 429, any 5xx response, or a contained network exception, receives one retry maximum. Non-transient failures receive no retry. Provider response text and secrets are never logged. An unexpected exception at the cron boundary produces only the fixed warning `[cron] digest delivery threw unexpectedly` and cannot break digest persistence or the cron.

## Personas

The central persona registry contains six demo personas:

| ID | Name | Role | Focus mapping |
| --- | --- | --- | --- |
| `steve` | Steve Feuerstein | Founder / CEO | None |
| `dave` | Dave Whorton | CMO / Founding Partner | `college-athletics` |
| `sarah` | Sarah Chen | Account Manager, Wells Fargo | None |
| `jason` | Jason Sroka | Chief AI Officer | None |
| `ryan` | Ryan Kooser | Sales Lead | `charlotte-market` |
| `michael` | Michael Robichaud | Sales, Golf and Premium Events | `golf-premium` |

The quick-login accounts and pinned passwords are demo credentials only. They are created and linked by `scripts/seed-auth-users.mjs` after the matching profile migrations are applied. They must not be treated as production identity setup or reused as production credentials.

The owner recommender sorts profiles in central registry order before scoring. Ryan and Michael were appended to that registry, so they sort last in equal-score owner tie-breaks, after the four original personas.

## Focus-area sourcing

Google News adds three labeled groups to the existing bounded rotation:

- `charlotte-market`: Carolina Panthers, Charlotte Hornets, Charlotte Knights, Charlotte Checkers, Charlotte FC, Charlotte Motor Speedway, Queens University of Charlotte, Davidson College, UNC Charlotte, and Charlotte venue, sponsorship, and sports-business terms.
- `college-athletics`: ACC, SEC, Big Ten, Big 12 sponsorship and official-partner terms, NIL deals, College Football Playoff sponsorship, and college naming-rights and multimedia-rights terms.
- `golf-premium`: PGA TOUR, LPGA, LIV Golf, major-championship sponsorship, golf hospitality, premium-event sponsorship, and tournament title sponsorship.

Each fetched focus item receives both the bare focus key and a tag formed from the shared `focus-area:` prefix. The digest recognizes those shared tags and also maps Ryan, Dave, and Michael relevance to their focus areas.

The rotating pool contains 64 queries: 14 existing rotating queries, 26 league and publication-proxy expansion queries, and 24 focus-area queries. Each four-hour run uses eight fixed core queries and four rotating slots. The full rotating pool cycles in 16 runs. Query, tier, and result caps remain unchanged.

Admission ordering has a known consequence. Core-query results are assembled first, the source result cap is applied before the Reasoner's database deduplication, and focus results can therefore be dropped on busy runs. The pre-authorized future correction is either database deduplication before the cap or round-robin admission across query groups. W6 documents this behavior but does not change it.

## Read-only Action API for Amazon Quick

All operations are GET-only under `/api/actions/{action}` and use `Authorization: Bearer QUICK_ACTION_SERVICE_TOKEN`. The token must be at least 32 characters and must differ from `CRON_SECRET`. Authentication fails closed. Audit records contain request metadata and hashes, never the raw token or raw query values. Responses use `Cache-Control: no-store`.

| Endpoint | Purpose | Bound |
| --- | --- | --- |
| `/api/actions/ask` | Search cited items and reviewed knowledge | At most 15 combined results |
| `/api/actions/get-account-portfolio` | Return an account's brands, sponsorships, and activation flags | No explicit row cap |
| `/api/actions/get-people` | Return canonical people and reviewed warm paths | People have no explicit row cap; warm paths are capped at 10 |
| `/api/actions/get-renewals` | Return upcoming renewals and overdue or aged tasks | Upcoming renewals use a 200-day window; task collections have no explicit row cap |
| `/api/actions/get-comms-history` | Return prior reviewed outreach records without sending anything | At most 50 touches |
| `/api/actions/get-ambush-signals` | Return ambush and activation signals with confidence and review status | At most 100 ambush rows and 100 activation rows |

`get-ambush-signals` excludes dismissed ambush rows and rejected or archived activation rows. Ambush rows expose `seeded_demo_data`, which is true when `source_item_id` is null. This prevents seeded demonstrations from being mistaken for live intelligence.

The Amazon Quick custom connector import artifact is `docs/openapi/deepintel-quick-actions.openapi.yaml`. It is OpenAPI 3.0.3, points to `https://deepintel-app.vercel.app`, documents bearer authentication, and covers success plus 400, 401, 404, 500, and 503 responses where each operation can produce them.

## Production migration application note

Main contains two migration files numbered 0035. Lexical ordering places both before 0036, and both are required. Production Supabase must apply this exact final set before live verification:

1. `0035_ambush_watchlist.sql`
2. `0035_digest_email_delivery.sql`
3. `0036_ryan_michael_personas.sql`

Apply migrations with the existing idempotent migration process. Do not omit either 0035 file because the shared number does not make either one optional.
