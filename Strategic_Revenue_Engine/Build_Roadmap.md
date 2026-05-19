# Strategic Revenue Engine: Build Roadmap

**Author:** Sam Shamber
**Date:** May 19, 2026
**Purpose:** Single index of the build queue from current state forward. Sequenced by leverage, not by alphabet. Each order has a one-paragraph scope and a clear dependency chain.

---

## Current state

What is live in production today, as of May 19, 2026, verified against the codebase (latest migration applied: `0022`):

- **Revenue Engine v0.1.** Prospect picker, Implementation.md generator, Outreach.mds generator, approval gate with locked Send.
- **Order 1: Comms History Layer.** Approved Outreach persists; the "Previous outreach to this prospect" panel renders; the generator reads prior touches with the silence-as-data rule.
- **Order 2: Strategy Oversight Agent.** Two-pass review (post-Implementation, post-Outreach), severity flags (High blocks send, Medium and Low are advisory), Reviewer flag panel with Acknowledge, Escalate, and Regenerate actions.
- **Order 3: Strategy Dev Agent.** Built and wired at `/strategy-admin`. Drafts new Strategy.md versions; approval workflow; `strategy_versions` table with history and diff. Now discoverable from the main app shell for admin and reviewer roles.
- **Order 4: Knowledge Base Layer.** `knowledge_items` corpus (migration 0017), three ingestion paths (PR Newswire mirror, admin ingest at `/knowledge-admin`, item-to-corpus promotion), verification status gating, synthesis agent with locked system prompt, citation validation, and the Ask DeepIntel mode toggle. Audit logging parallel to the existing Curator audit.
- **Order 4.5: Knowledge Base LLM Verification Agent.** Second-pass LLM verifier runs on every successful synthesis, fails closed on infrastructure errors, gates the user-facing answer.
- **Order 5: Brand and Property Entity Layer (live as of May 19, 2026).** Brand, Property, and Sponsorship as first-class canonical entities (migrations 0018–0022). Resolver agent runs forward-only on every new ingested item; Entity Admin curation surface at `/entity-admin`; public Brand and Property detail pages at `/brand/[id]` and `/property/[id]`; entity badges on every Team Feed item card; entity-aware Implementation and Outreach generators receive the prospect's existing portfolio as a structured prompt input; historical items + deals backfill via admin endpoints.
- **Ask DeepIntel.** Semantic search over `items` via pgvector and OpenAI embeddings, with the Ask Curator re-ranking, annotating with "why matched" lines, scoring SportsBiz relevance, and returning a theme line. Knowledge Base mode adds the synthesis pass + verifier pass, returning cited paragraph answers with `[corpus_id:<id>]` tags.
- **My Briefing, Team Feed, Deal Ops.** Operational tabs powered by the items table, seven source agents (Google News, SEC EDGAR, Federal Register, Reddit, HackerNews, PR Newswire, Crunchbase sports-tech), the owner-recommender, and the deal-maintenance cron. Team Feed item cards now render Brand and Property badges sourced from the BP-4 entity-badge bulk helper.

---

## The queue, sequenced by leverage

### Surfacing Strategy Admin and Knowledge Admin in the main app (live)

**Status: Live in production.** Strategy Admin (admin and reviewer roles) and Knowledge Admin (admin role only) entry points now render in the main app shell when the session persona has the matching role. Role gates on the pages themselves are unchanged; only the navigation surface was added.

### Order 4: Knowledge Base Layer (live)

**Status: Live in production.** Spec: `Spec_Order_4_Knowledge_Base_Layer.md`. The `knowledge_items` table is live (migration 0017). PR Newswire mirror writes corpus rows alongside feed items. `/knowledge-admin` accepts direct markdown ingest. `/api/knowledge-admin/promote` promotes items to corpus. The synthesis agent (`src/lib/knowledge-base-agent.ts`) runs after the Ask Curator when the user is in Knowledge Base mode, with the locked synthesis system prompt enforcing strict citation discipline. The Ask DeepIntel tab now has a mode toggle between Search the feed and Ask the Knowledge Base. Verification status gating (`reviewed` and `canonical` only in production queries) and citation validation (every `[corpus_id:<id>]` must resolve) are wired.

### Order 4.5: Knowledge Base LLM Verification Agent (live, shipped in PR #67)

**Status: Live in production**, shipped as part of PR #67 alongside the sentence-splitter calibration. Codex round-4 review of PR #67 ruled that residual abbreviation-merge leaks in the syntactic splitter (lowercase-neutral run-on and uppercase-title run-on) could not be deferred to a follow-up Order without violating the locked §3 "immediately followed" rule; the verification agent had to ship with the splitter fixes, not after.

Spec: `Spec_Order_4_Knowledge_Base_Layer.md` §6 (locked verbatim verification system prompt) and §7 (verification pipeline wiring). Code: `src/lib/knowledge-base-verifier.ts` plus the integration in `src/lib/knowledge-base-agent.ts:synthesizeKnowledgeBaseAnswer`.

How it works: after the synthesis pass produces a candidate answer and the strict per-sentence citation validator passes, the verification agent takes the answer plus the kept corpus set's IDs and emits a structured verdict — `{"verdict": "ok"}` or `{"verdict": "uncited_claim", "uncited_claims": [...]}`. An `uncited_claim` verdict triggers the existing retry path with retry guidance that names the verifier's specific findings. If the retry still fails verification, the user sees the fallback string. The agent runs at temperature 0 for determinism, shares the cached SYSTEM_PROMPT with the synthesis agent so calls bill at cache-read rates after the first call of a deployment, and fails soft on infrastructure errors (timeout / parse error / provider error degrade to "trust the strict validator").

The verifier's clause-level rule covers the splitter residuals semantically: abbreviation-merge leaks where "X Inc. The next year [x]" or "...by Dr. it shows X [x]" hide an uncited earlier clause behind a later citation are now caught at the LLM layer regardless of which way the splitter calibrated the period suppression.

Cost: one additional Claude call per Knowledge Base query in synthesis mode. Cache-read pricing after first call. The `verifier_status` field on the audit_log row makes the verifier's outcome (`ok` / `uncited_claim` / `timeout` / `parse_error` / `error` / `not_run`) visible to forensic analysis.

### Order 5: Brand and Property Entity Layer (live, shipped May 14–19, 2026 in PRs #68–#73)

**Status: Live in production.** Spec: `Spec_Order_5_Brand_Property_Entity_Layer.md`. Promoted sponsorship from a stream of items to a structured relational domain model. Six sub-PRs:

- **BP-1 — schema + types (PR #68, migration 0018).** Five new tables: `brands`, `properties`, `sponsorships`, `sponsorship_activations`, `resolver_review_queue`. Locked enums for vertical, property kind, sport category, sponsorship designation, sponsorship category, sponsorship status, activation asset kind. Soft-delete via `is_deleted`. Append-only audit triggers. Partial unique "at most one active per Brand × Property × designation" index. Alias normalization with title-case preference.
- **BP-2 — sponsorship entity resolver agent (PR #69, migration 0019).** Server-side agent that runs after every reasoner ingest pass. Heuristic word-boundary matching against `brands` and `properties`; LLM fallback over top candidates when heuristic is ambiguous; atomic `resolver_auto_link` RPC for high-confidence matches; pending review-queue rows otherwise. Locked §2.5 verbatim system prompt. Three-block prompt stack (cached SYSTEM_PROMPT + §2.5 + additive task-scoping).
- **BP-3 — Entity Admin curation UI (PR #70, migration 0020).** Three-tab admin surface at `/entity-admin`: Review Queue, Brands, Properties. Approve / Reject buttons per queue row; inline brand/property override dropdowns; optimistic UI. Backed by the atomic `admin_approve_review_row` RPC that locks the pending row, validates soft-delete state, finds-or-creates the sponsorship, performs cross-sponsorship attribution checks, writes the audit row, and flips the review status to approved — all in one transaction. Mirrored `admin_reject_review_row` for transactional rejects.
- **BP-4 — public Brand/Property detail views + Team Feed entity badges (PR #71).** Server-rendered `/brand/[id]` and `/property/[id]` pages. Each carries header + Sponsorships panel + Activation assets stub + Recent signals panel. Soft-deleted entities 404. Team Feed item cards render entity badges (brand pills accent-blue, property pills emerald) sourced from `getEntityBadgesBulk()`, deduped by type + entity_id + designation.
- **BP-5 — entity-aware Revenue Engine inputs (PR #72).** Implementation and Outreach generators now receive a structured `ENTITY_PORTFOLIO_CONTEXT` block carrying the prospect's existing Brand + Property portfolios. A conditional `_ENTITY_PORTFOLIO_RULE` is appended to the system stack ONLY when context exists. Rules direct the generator to surface DB-grounded overlaps (same `property_kind` AND `sport_category`) under "Risk flags" (Implementation) or "Needs verification" (Outreach) rather than ignoring them or refusing the pitch. Full provenance (brand_ids, property_ids, rendered_sponsorship_ids, portfolio_cap_engaged) on every audit row. §3 verbatim contracts (`OUTREACH_VERBATIM_SYSTEM_PROMPT`, Oversight §3) remain untouched.
- **BP-6 — historical items + deals backfill (PR #73, migrations 0021 + 0022).** Two admin endpoints — `POST /api/admin/backfill/items` and `POST /api/admin/backfill/deals` — run bounded per-batch backfills over historical items and existing deals. Items backfill calls the BP-2 resolver in queue-only mode (`allowAutoLink: false`); historical decisions never auto-link and always wait for admin approval. Deals backfill is heuristic-only: brand candidate is deterministic via `deal.account_id → brands.account_id`; property candidate is word-boundary against `deal.deal_name`. Paginated scan (200 rows × 25 pages = 5000 candidates examined per invocation) with `scan_exhausted` flag so admin loops know when the backlog is truly drained. Migration 0022 extends the approval RPC for deal-candidate rows with XOR `source_item_id`/`candidate_deal_id` invariants and a cross-link conflict check.

Known follow-up: **Order 5b — Oversight Agent sees `ENTITY_PORTFOLIO_CONTEXT`.** Lockstep update to Spec_Order_2 §3 verbatim text + agent constant in one commit so the Strategy Oversight Agent enumerates the entity portfolio as a grounding source. Not blocking on Order 6.

### Order 6: People and Relationship Intelligence Layer

Adds the agent that walks the `account_people` table (schema already present, matcher absent) to resolve prospect signals to specific decision-makers, and to surface warm-path relationships through contractors, advisors, and board members. Builds a `relationships` table for the graph (person-to-person, person-to-company) sourced from public LinkedIn-style data, internal CRM, and admin-curated entries. Outputs a "warm paths to this prospect" panel inside the Revenue Engine and inside the Brand detail page. Includes automated prospect profile assembly (college attended, city of residence, career history) from public sources, gated by admin review before going into the canonical `account_people` table. Locked system prompt for the relationship resolver. Hard rules around PII: only public information; explicit per-source provenance on every claim; no inference of relationships not in the source data. Depends on Order 5 because warm-path graphs cite Brand and Property entities.

### Order 7: Outreach Voice Layer (few-shot tone packs)

Adds a per-sender tone profile pipeline. For each persona that needs to send outbound outreach (initial scope: Michael R, Dave, Steve, and any others added in this order's persona expansion), pull the sender's last month of sent email or a roughly 20-example tone-sample upload. Compute a tone profile that the Outreach generator uses as few-shot examples for that sender's drafts. Includes a Gmail/Outlook OAuth integration scoped to the read-sent-mail permission only. Includes persona expansion: the current four personas (steve, dave, sarah, jason) extend to seven (add michael_r, michael_d, ryan, ty) so that every team member who would use the system has an account. Locked system prompt update for the Outreach generator that names how the tone profile is consumed (as few-shot examples, not as a directive). Hard rules: tone profile is read-only context, never persisted into the generated artifact, never shared cross-persona. Depends on Order 5 because brand-aware tone may differ per brand.

### Order 8: Distribution Layer

Adds the export and delivery surfaces Steve asked for. Three additions: a CSV/XLSX export endpoint per major view (Team Feed filtered set, Deal Ops list, Brand detail, Property detail, My Briefing); a Google Docs export that renders a briefing or a brand portfolio as a styled doc; an email digest delivery option per persona (daily or weekly, time-of-day configurable, content scoped by the persona's existing watchlist and source_weights). Includes an unsubscribe link and a delivery-failure audit row. Locked-content rules: every exported artifact contains a footer with the export timestamp, the persona who exported, and a one-line provenance note pointing to the source view. No exported artifact can carry fabricated data; the export is a snapshot of the live system at the moment of export. Smaller spec than Orders 5 and 6; could land in two to three days of focused work once Order 5 is live (because Brand and Property detail pages are the most interesting things to export).

### Order 9: HubSpot Integration

Wires the existing schema placeholders (`crm_links`, `crm_provider`, `crm_deal_id`) to a real HubSpot client. Two-way sync: SportsBiz Deals reflect in HubSpot, HubSpot deal updates flow back to SportsBiz Deal Ops. Per-persona OAuth so each user authorizes their own HubSpot session. Includes a sync conflict-resolution policy (HubSpot wins for ownership and stage; SportsBiz wins for source items and oversight flags). Audit log captures every sync direction and field-level change. Locked rules: no destructive sync; deletions on either side require explicit admin acknowledgment; the integration is read-write for new and updated rows, never for delete. Depends on HubSpot workspace credentials being provisioned, which is the only real prerequisite outside this codebase.

### Order 10: Source Coverage Extensions

Adds the trade-publication and platform sources Steve, Dave, and Ryan named. Initial additions in this order: LinkedIn (Dave's early-indicator ask; via a manual ingest tool first, then API when access is provisioned), Sports Business Journal (paid feed where available, RSS otherwise), Front Office Sports, Sportico, The Athletic, JohnWallStreet, SportBusiness. Each new source is a sibling agent under `src/lib/sources/` following the existing pattern, with category-aware parsing rather than treating each as generic news. Adds source-quality scoring per source (some sources are signal-rich, others are commentary); the existing per-persona `source_weights` field gets defaults for each new source. Locked rules: no source ingests without a public terms-of-service review confirming feed use is permitted; every ingested item carries a provenance link back to the original publication. Smaller in scope than Orders 5 through 9 but high-impact for daily relevance.

---

## Dependency graph

```
[Live] Surface Strategy Admin and Knowledge Admin
    |
    v
[Live] Order 4: Knowledge Base Layer
    |
    +---> [Live] Order 4.5: KB LLM Verification Agent (shipped in PR #67)
    |
    v
[Live] Order 5: Brand and Property Entity Layer (shipped May 14–19, PRs #68–#73)
    |
    +---> [Next, queued] Order 5b: Oversight Agent sees ENTITY_PORTFOLIO_CONTEXT
    |
    +---> [Next, queued] Order 6: People and Relationship Intelligence
    |
    +---> Order 7: Outreach Voice Layer
    |
    +---> Order 8: Distribution Layer
    |
    +---> Order 9: HubSpot Integration
    |
    +---> Order 10: Source Coverage Extensions
```

Orders 6 through 10 are siblings depending on Order 5; now that 5 is live they can be sequenced in any order or run in parallel by separate developers. The recommended order matches the leverage ranking: 5b (close the Oversight Agent's view of entity context — small lockstep change), 6 (warm paths into prospects), 7 (voice quality on outreach), 8 (distribution outside the app), 9 (HubSpot loop closed), 10 (broader source coverage).

---

## What is intentionally not in this roadmap

This roadmap covers Pilot 1 (Sponsorship Intelligence and Revenue Generation Workbench) only.

Pilot 2 (Internal Operations Copilot) and the Fast Win (S3 to MySQL workflow) are separate workstreams with their own specs. They share the architectural substrate (locked system prompts, audit logs, semi-autonomous approval gates) but the buildouts are independent. Pilot 2 starts with Jason's own survey ask: meeting attendance, project plan reconciliation, weekly leadership summary. The Fast Win is a deterministic workflow plus Lambda for the S3 import bottleneck Michael Daley flagged.

---

*End of roadmap. Update as Orders complete or scopes shift.*
