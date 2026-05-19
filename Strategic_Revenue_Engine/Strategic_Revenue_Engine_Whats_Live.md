% Strategic Revenue Engine: What's Live in Production
% Sam Shamber
% May 19, 2026

# Strategic Revenue Engine: What's Live in Production

**Live URL:** [https://deepintel-app.vercel.app](https://deepintel-app.vercel.app). Revenue Engine tab. Admin surfaces at *Strategy admin* (admin and reviewer roles), *Knowledge admin* (admin role), and *Entity admin* (admin role) reachable from the main app shell. Public Brand and Property detail pages at `/brand/[id]` and `/property/[id]`.

**As of:** May 19, 2026. All migrations applied (latest: 0022). All smoke tests green. The Strategic Revenue Engine, the Knowledge Base layer, and the Brand/Property entity layer are live in production.

---

## Bottom line for Steve, Jason, and Dave

The Strategic Revenue Engine is the full six-layer learning system the May 6 architecture diagram describes, plus a shared Knowledge Base substrate on the Ask DeepIntel surface and a relational Brand/Property entity layer underneath. Every box and every arrow has a corresponding product surface:

1. **The capability-grounded generator** ships email drafts that cite Strategy.md or stay silent. The §3 verbatim system prompt is the preventive layer.
2. **The Comms History layer** records every approved draft and feeds it back into future generations so the engine does not repeat itself.
3. **The Strategy Oversight Agent** runs after every draft as a separate-LLM review pass, emits structured flags when claims do not ground in source content, and blocks approval for High-severity flags.
4. **The Reviewer surface** lets a human acknowledge, escalate, or regenerate any flag, with full audit chain.
5. **The Strategy Dev Agent** turns Strategy.md from a static Plan extract into a living, versioned, Reviewer-approved artifact. An Ops Team Member edits seven structured capability inputs through the admin surface, the agent synthesizes the canonical Strategy.md draft preserving the verbatim Compliance and Privacy Boundary, and a Reviewer approves the new version. Every downstream agent grounds against the new canonical from the next request forward.
6. **The Knowledge Base layer** adds a markdown-backed corpus (`knowledge_items`) of press releases, deal histories, terminology, case studies, and internal reference content. The Ask DeepIntel tab gains a mode toggle between feed search and the Sports Biz Knowledge Base. In knowledge mode, the existing Ask Curator runs over the corpus, then a synthesis agent writes a cited paragraph answer with `[corpus_id:<id>]` tags that resolve to specific corpus rows. An LLM verification second-pass runs on every synthesis answer in production (Order 4.5) and fails closed on infrastructure errors. The same corpus is now a grounding input alongside the Brand/Property entities below.
7. **The Brand/Property entity layer (Order 5).** Brand, Property, and Sponsorship are first-class canonical entities with designation language (Title Sponsor, Presenting Sponsor, Official Beer of, Powered By), sponsorship category, dates, AOR, rights fees with source citation, status (active / rumored / announced / expired / negotiating / terminated_early), and a sibling `sponsorship_activations` table for the marketing/advertising/promotional assets Steve asked about. The system answers Dave's "which sponsors does this brand have, which brands does this property have" question structurally. Every Brand has a `/brand/[id]` detail page; every Property has a `/property/[id]` page. Feed items render entity badges that link into those pages. The Revenue Engine Implementation and Outreach generators receive the prospect's existing portfolio as a structured prompt input, so an outbound pitch knows which sport categories and property kinds the brand already holds and surfaces overlaps under "Risk flags" or "Needs verification" rather than ignoring them.

This is the structural answer to Steve's §7 Q13 hallucination-tolerance question (Plan), Dave's "incomplete, outdated, or simply incorrect" sponsorship-attribution complaint, and Steve's "brand's portfolio" briefing ask all at once: a generation-time guard, a separate review-time guard, a Reviewer surface to act on what slips through, a strategic-update loop so the source-of-truth document evolves with the business, a citation-validated knowledge surface, and a relational entity model that turns every briefing item into a node in a brand's portfolio rather than a standalone card. Not policy. Mechanism.

---

## What you'll see in the app

Open the **REVENUE ENGINE** tab. Pick a real prospect from the live signal stream (currently 5 sports-tech investment candidates including Genius Sports). Top-to-bottom, the page now does this:

### 1. Prospect picker

Five real candidates from the live investment-signal feed (Google News, Crunchbase, SportTechie). Each card shows the headline, source, freshness, and either an "Investment signal" chip (no linked account) or a cyan account name (linked to a known SportsBiz target account).

### 2. Previous outreach panel *(only when prior touches exist)*

If you've approved any outreach to this account before (same item OR same linked account), the gold **"PREVIOUS OUTREACH TO ..."** panel appears with the touch count, the most recent date and approver, and the angle summary of the most recent touch. Click "View full history" to see every prior approved draft, expandable in place.

### 3. Two generated panes

**IMPLEMENTATION**: a per-prospect strategic brief grounded in Strategy.md and the prospect's signal. Five required sections; ~250-450 words.

**OUTREACH**: the email draft itself. Subject + Body, 60-200 words, every claim grounded in Strategy.md or Implementation. If the model can't ground a claim, it's omitted or surfaced under a "Needs verification" footer.

### 4. Approval gate

Checkbox: *"I confirm every claim in this outreach is grounded in our strategic positioning."* Send writes the verbatim approved Outreach to `comms_history` (the substantive content store) plus an `audit_log` row (governance metadata). No actual email is sent in v0.1.

**Send is locked when High-severity oversight flags are open.** The button reads *"Send (resolve N High flags first)"* until every High flag has been Acknowledged, Escalated, or Regenerated.

### 5. Oversight flags panel *(only when flags are open)*

Below the approval gate. For each open flag:

- **Severity badge**: red for High, amber for Medium, yellow for Low.
- **Source artifact**: Implementation or Outreach (depending on which generation triggered the flag).
- **The quoted claim** that didn't ground.
- **What it should have grounded against** (Strategy.md, Implementation, the prospect signal, or Comms History).
- **One-sentence explanation** of why it didn't ground.

Three resolution buttons per row:

- **Acknowledge**: accept the flag with a required reason. Reviewer takes responsibility for the claim.
- **Escalate**: flag it for a senior reviewer with optional context.
- **Regenerate**: discard the artifact and re-run the generator. Original is archived to `regenerated_artifacts`; new oversight pass runs on the new artifact. Implementation regenerate cascades, and the downstream Outreach automatically re-fires against the new brief.

Resolution mutations are persisted, idempotent, and forensically chained back to the original generation event.

### 6. Ask DeepIntel: mode toggle, Knowledge Base synthesis, and verification

The **ASK DEEPINTEL** tab now offers two modes:

- **Search the feed** is the existing experience: semantic search over `items` with the Ask Curator re-ranking, the "why matched" annotation per kept item, and the theme line.
- **Ask the Knowledge Base** runs against the `knowledge_items` corpus (press releases, deal histories, terminology, case studies, internal reference). The Curator runs first; then a synthesis agent reads the curated kept set and writes a cited paragraph answer. Every factual claim carries a `[corpus_id:<id>]` tag that resolves to a specific corpus row. A **second-pass LLM verifier** (Order 4.5) then re-reads the answer + the cited rows and either passes the answer through to the user or fails closed on grounding violations. The verifier is the second wall against fabrication on the Knowledge Base surface, parallel to the Strategy Oversight Agent on the Revenue Engine surface.

The synthesis output renders as three blocks in the UI: the Answer paragraph with clickable citation pills, the Citations list, and the Sources-used kept-card list. Citations resolve to a side drawer showing the full corpus item. Verification status gates retrieval: only `reviewed` and `canonical` rows surface in production queries. `unverified` rows ingested via PR Newswire mirror or item promotion stay hidden until an admin acknowledges them as `canonical` in the Knowledge Admin surface.

### 7. Team feed: entity badges

Every item card in the **Team Feed** now renders linked-entity badges underneath the headline. Brand pills are accent-blue; Property pills are emerald. Clicking any badge opens the entity's detail page in the same tab. Badges only render when the resolver has linked the item to a real (non-soft-deleted) Brand × Property sponsorship — never inferred from headline text alone.

### 8. Brand and Property detail pages

- **`/brand/[id]`** — server-rendered Brand profile. Header (canonical_name + aliases + vertical + country + AOR), Sponsorships panel (every non-deleted sponsorship with its property name, designation, dates, rights fees if sourced, status), Activation assets stub (placeholder for the Steve-requested marketing/advertising/promotional collateral grid), Recent signals panel (the source items that contributed to those sponsorships).
- **`/property/[id]`** — mirror of the Brand page from the Property side: every sponsor of the property, every recent signal that named it.

Both pages are auth-gated by the middleware; soft-deleted entities 404; recent-signals lists are scoped to live sponsorships only so a soft-deleted counterparty's signals do not leak.

### 9. Admin surfaces

Three admin entry points now render in the main app shell when the session persona has the matching role:

- **Strategy admin** (admin and reviewer roles) at `/strategy-admin`: edit the seven Strategy.md capability blocks, submit a draft for Reviewer approval, view version history with diff.
- **Knowledge admin** (admin role only) at `/knowledge-admin`: ingest markdown corpus rows directly, promote items to corpus, acknowledge `reviewed` rows to `canonical`. Every action is audit-logged.
- **Entity admin** (admin role only) at `/entity-admin`: three-tab surface — Review Queue (resolver candidates pending approval), Brands (create / edit / soft-delete canonical Brand rows), Properties (mirror for Property rows). Approval is the only path from a resolver candidate to a canonical Sponsorship row; the atomic `admin_approve_review_row` RPC handles cross-sponsorship attribution and deal-link conflict checks inside one transaction.

---

## What shipped this round (May 7-9, 2026)

| Layer | What it does | PRs | Surfaces in the app |
|---|---|---|---|
| **Comms History** (Order 1) | Persists every approved Outreach. Surfaces prior touches in a Previous-outreach panel. Feeds prior-touch context into the generator with a locked "don't repeat the most recent angle" rule. | #45, #46, #48 | "Previous outreach to ..." panel; new approved drafts inform every future generation |
| **UI cleanup** | Stripped all dev jargon ("Strategy.md", "Implementation.md", "Outreach.mds", "(in prototype)", "(in next 2 PRs)") from the user-facing copy. Strategy pane removed from the UI; data path retained for re-enable. | #47 | Revenue Engine page now reads as a product, not a scratchpad |
| **Strategy Oversight Agent. schema + Pass 1** (SO-1) | New `oversight_flags` table. Separate LLM agent runs after every successful Implementation generation, grades the brief against Strategy.md + signal, emits structured flags. | #49 | Detective layer engaged on every Implementation. Audit row stamps full provenance. |
| **Strategy Oversight Agent. Pass 2 + reader + UI** (SO-2) | Same agent runs after every successful Outreach generation, against Strategy.md + signal + Implementation + Comms History. Reader API + the Oversight Flags panel that surfaces flags below the approval gate. | #50 | New Oversight Flags panel; Pass 2 catches the broader claim space (the email is where fabrication risk lives) |
| **Resolution + High-flag block** (SO-3a) | Reviewer can Acknowledge (with reason) or Escalate any flag. High flags lock the approval Send button server-side and client-side until resolved. | #51 | Acknowledge / Escalate buttons; Send copy changes to "Send (resolve N High flags first)" |
| **Regenerate + archive + cascade** (SO-3b) | Reviewer can Regenerate the flagged artifact. Original archived verbatim with old-and-new lineage. New oversight pass runs immediately on the regenerated artifact. Implementation regen cascades. Outreach auto-re-fires. | #52 | Regenerate button (active for the first time); cascade message for Implementation regens |
| **Strategy Dev Agent. schema + dormant agent + DB-first reader** (SD-1) | New `strategy_versions` table with v0.1 seed (the prior Plan-extracted Strategy.md, byte-for-byte). Strategy Dev Agent ships dormant with a verbatim §3 system prompt that preserves the Compliance and Privacy Boundary character-for-character. `getStrategyMarkdown()` now reads the canonical row from the DB, falling back to Plan extract on read failure. | #55 | Zero behavior change at deploy time; downstream agents now ground against the DB row instead of the static extract |
| **Strategy Dev Agent. admin draft submission** (SD-2) | New `/strategy-admin` admin surface (admin role only). Seven editable capability blocks + read-only Compliance and Privacy Boundary block + "Submit for Reviewer approval" button that runs the Strategy Dev Agent and persists a draft row. Server-side validation rejects the SD-1 seed placeholder. | #56 | Strategy Admin link in the Revenue Engine header (admin only); admin form with localStorage save + submit |
| **Strategy Dev Agent. Reviewer approval + version history + diff view** (SD-3) | Three-tab admin UI: Edit inputs, Version history, Diff view. Reviewer (Steve / Dave) can approve a draft → version_number assigned, prior canonical archived, new approved row written, all in one Postgres transaction. "Set as canonical" reverts to any archived version. Diff view shows side-by-side line-level diff of any two versions. | #57 | New tabs in `/strategy-admin`; Reviewer Approve / Set-as-canonical actions in Version history modal; jsdiff-style colored diff in Diff view |

**Four new database tables this build, all RLS service-role-only:** `comms_history`, `oversight_flags`, `regenerated_artifacts`, `strategy_versions`. Two new Postgres functions: `approve_strategy_version()` (atomic Reviewer approval primitive) and `list_strategy_versions_summary()` (metadata-only list payload). No customer-personal-data anywhere; only public-source signals and persona attribution.

---

## What shipped this round (May 13, 2026)

| Layer | What it does | Surfaces in the app |
|---|---|---|
| **Strategy Admin discovery** | Adds discoverable entry points from the main app shell to `/strategy-admin` (admin and reviewer roles) and `/knowledge-admin` (admin role only). Role gates on the pages themselves are unchanged; the change is the navigation surface, not the auth model. | Strategy Admin and Knowledge Admin links render in the main app shell for the matching personas |
| **Knowledge Base Layer schema** (Order 4, KB-1) | New `knowledge_items` table parallel to `items` but semantically a curated corpus, not a stream. Fields: stable corpus ID, `source_kind` enum (`press_release`, `deal_history`, `terminology`, `case_study`, `internal_reference`), title, body_markdown, embedding column (pgvector-compatible), `verification_status` enum (`unverified`, `reviewed`, `canonical`), `source_url`, `internal_doc_tag`, `author_persona_id`, `source_item_id`, `superseded_by` for append-only updates, `acknowledged_by` and `acknowledged_at` for the canonical lifecycle. New RPC `match_knowledge_items()` mirrors the existing `match_items` pattern, filtering by default to `verification_status IN ('reviewed', 'canonical')`. | Foundation for the Knowledge Base chatbot; no user-visible surface change in this PR |
| **Knowledge Base ingestion paths** (KB-2) | Three additions: (a) PR Newswire source agent now writes a `knowledge_items` mirror row for every press-release item, classified as `press_release` with `verification_status: unverified`, reusing the items embedding to avoid double-embedding cost. (b) New admin route `/api/knowledge-admin/ingest` lets an admin paste markdown directly; rows land as `reviewed`. (c) New admin route `/api/knowledge-admin/promote` promotes an `items` row to corpus with `source_item_id` backlink. Canonical status cannot be set at insert; only `/api/knowledge-admin/acknowledge` promotes a `reviewed` row to `canonical`. | New Knowledge Admin page with ingest form, recent-corpus list, and acknowledge buttons; PR Newswire flow now produces corpus rows in addition to feed items |
| **Knowledge Base synthesis agent** (KB-3) | New agent `knowledge-base-agent.ts` with verbatim-locked synthesis system prompt. Runs after the Ask Curator when the user is in Knowledge Base mode. Strict citation discipline: every factual claim carries a `[corpus_id:<id>]` tag that resolves to a real row in the curator's kept set; sentence-by-sentence claim validation; fail-soft to the "knowledge base does not have this information" line when retrieval is empty or curator status is not ok. Same cached `SYSTEM_PROMPT` pattern as the existing Curator for cost discipline. | Synthesis agent powers the Answer block when Ask DeepIntel is in Knowledge Base mode |
| **Ask DeepIntel mode toggle and KB rendering** (KB-4) | `/api/search` route gains a `mode` parameter (`feed` default, `knowledge_base` opt-in). Knowledge Base mode retrieves from `knowledge_items` instead of `items`, runs the same Curator, then runs synthesis. New rendering blocks in the UI: Answer paragraph with clickable `[corpus_id:<id>]` pills, Citations list, Sources-used kept-card list, side drawer for full corpus item bodies. The existing feed-search mode is unchanged. | Ask DeepIntel header gets a two-button mode toggle; chip suggestions retune by mode |
| **Audit log extensions** (KB-5) | Three new audit-log patterns, all PII-safe via query hashing: `agent_id: "knowledge_base"` with tools `synthesize_answer`, `ingest_corpus`, and `acknowledge_canonical`. Tokens, cache hits, durations, kept and cited corpus IDs, and status all logged per call. Parallel to the existing Curator audit. | Operational visibility into the Knowledge Base flow; no user-visible surface |

**One new database table this build:** `knowledge_items`. New RPC: `match_knowledge_items()`. No customer-personal-data; the corpus is curated reference content with public-source provenance and admin-attributed authorship.

---

## What shipped this round (May 14–19, 2026)

Order 5 — Brand and Property Entity Layer — shipped as six sub-PRs (BP-1 through BP-6) plus a parallel Order 4.5 fix to the Knowledge Base verifier earlier in the week.

| Layer | What it does | PRs | Surfaces in the app |
|---|---|---|---|
| **Knowledge Base sentence-splitter hardening** (Order 4.5) | LLM verifier's sentence-by-sentence claim validator now handles decimals and abbreviations correctly so legitimate KB answers don't get falsely flagged as ungrounded. Verifier remains second-pass after synthesis and fails closed on infrastructure errors. | #66, #67 | Knowledge Base answers grounded by construction, with reduced false-positive verifier fails |
| **BP-1 — schema + types** | New tables: `brands`, `properties`, `sponsorships`, `sponsorship_activations`, `resolver_review_queue`. Locked enums (BrandVertical, PropertyKind, PropertySportCategory, SponsorshipDesignation, SponsorshipCategory, SponsorshipStatus, ActivationAssetKind). Soft-delete via `is_deleted`, append-only audit triggers, partial unique "at most one active per Brand × Property × designation" index, alias normalization with title-case preference. Migration `0018_brand_property_entities.sql`. | #68 | No user-visible surface; foundation for everything below |
| **BP-2 — sponsorship entity resolver agent** | Server-side agent that runs after every reasoner ingest pass. For each sponsorship-relevant new item, heuristic word-boundary matching against `brands` and `properties`; LLM fallback over top candidates when the heuristic is ambiguous; atomic `resolver_auto_link` RPC for high-confidence matches; pending review-queue rows otherwise. Locked §2.5 verbatim system prompt. Three-block prompt stack: cached SYSTEM_PROMPT + §2.5 + additive task-scoping. Migration `0019_brand_property_resolver_invariants.sql` ships the auto-link RPC and partial-unique invariants. | #69 | Resolver runs forward-only on every new item the cron ingests; admin sees the resulting queue rows in Entity Admin |
| **BP-3 — Entity Admin curation UI** | Three-tab admin surface at `/entity-admin`: Review Queue, Brands, Properties. Approve / Reject buttons per queue row; inline brand/property override dropdowns; optimistic UI. Backed by the atomic `admin_approve_review_row` RPC (migration `0020_admin_approve_review_row.sql`) that locks the pending row, validates soft-delete state on the chosen Brand and Property, finds-or-creates the sponsorship, performs cross-sponsorship attribution checks, writes the audit row, and flips the review status to approved — all in one transaction. | #70 | New `/entity-admin` link in the app shell (admin role only); approval is the only path from resolver candidate to canonical Sponsorship row |
| **BP-4 — public Brand/Property detail views + Team Feed entity badges** | New server-rendered pages: `/brand/[id]` and `/property/[id]`. Each carries header + Sponsorships panel + Activation assets stub + Recent signals panel. Soft-deleted entities 404. Team Feed item cards gain entity badges (brand pills accent-blue, property pills emerald) sourced from `getEntityBadgesBulk()`, deduped by type + entity_id + designation. | #71 | Brand and Property pages live; entity badges visible on every Team Feed card that has a resolved sponsorship |
| **BP-5 — entity-aware Revenue Engine inputs** | The Implementation and Outreach generators now receive a structured `ENTITY_PORTFOLIO_CONTEXT` block carrying the prospect's existing Brand portfolio (linked Brand → its full sponsorship portfolio with property counterparties, designations, dates, status, sourced annual values) and Property portfolio (mirror from the property side). A conditional `_ENTITY_PORTFOLIO_RULE` is appended to the system stack ONLY when context exists. Rules direct the generator to surface DB-grounded overlaps (same `property_kind` AND `sport_category`) under "Risk flags" (Implementation) or "Needs verification" (Outreach) rather than ignoring them or refusing the pitch. Provenance flows in every audit row: brand_ids, property_ids, rendered_sponsorship_ids, portfolio_cap_engaged. §3 verbatim contracts (`OUTREACH_VERBATIM_SYSTEM_PROMPT`, Oversight `§3`) remain untouched. | #72 | Implementation and Outreach drafts now reason about the brand's existing sponsorship portfolio rather than treating every prospect as a blank slate |
| **BP-6 — historical items + deals backfill** | Two admin endpoints — `POST /api/admin/backfill/items` and `POST /api/admin/backfill/deals` — run bounded per-batch backfills over historical items and existing deals. Items backfill calls the BP-2 resolver in **queue-only mode** (`allowAutoLink: false`); historical decisions never auto-link to canonical and always wait for admin approval in BP-3. Deals backfill is heuristic-only: brand candidate is deterministic via `deal.account_id → brands.account_id`; property candidate is word-boundary against `deal.deal_name`. Paginated scan (200 rows × 25 pages = 5000 candidates examined per invocation) with `scan_exhausted` flag so admin loops know when the backlog is truly drained. Migrations `0021_bp6_deal_candidates.sql` + `0022_bp6_approve_deal_candidates.sql` extend the review queue and the approval RPC for deal-candidate rows with XOR `source_item_id`/`candidate_deal_id` invariants and a cross-link conflict check. | #73 | Admin runs the two endpoints in a loop after the staged rollout window; every resulting queue row passes through `/entity-admin` |

**Five new database tables this build:** `brands`, `properties`, `sponsorships`, `sponsorship_activations`, `resolver_review_queue`. Two new RPCs: `resolver_auto_link()` (BP-2 atomic find-or-create-sponsorship + audit) and `admin_approve_review_row()` (BP-3 atomic approval, extended in BP-6 to handle deal-candidate rows; mirrored by `admin_reject_review_row()` for transactional rejects). Five new migrations: `0018`, `0019`, `0020`, `0021`, `0022`. No customer-personal-data; the entity layer is curated public-source canonical data with admin-attributed creation.

---

## The forensic chain (Steve's hallucination question)

Every generated artifact carries a **16-hex sha256-truncated content hash** that chains by construction across the entire flow. A single forensic query can reconstruct any approved or regenerated outreach end-to-end:

```
Implementation generation (audit_log.result_hash)
  → Outreach generation (args.implementation_md_hash matches above
                         + audit_log.result_hash = new hash)
    → Approval (comms_history.outreach_md_hash matches above
                + outreach_md = verbatim content stored)
      → Oversight pass (oversight_flags.source_result_hash = same)
        → Resolution audit (audit_log.result_hash = same;
                            args carry flag_id, action, reason)
        → Regenerate archive (regenerated_artifacts.source_result_hash = old;
                              new_result_hash = the artifact that superseded it)
```

If a fabricated claim ever lands in front of a prospect, the chain tells us exactly which generation event produced it, who approved it, what the oversight agent saw at the time, who reviewed any flags, and what the source content was. Forensic completeness is the structural guarantee. not a policy promise.

---

## What's next

With Orders 1 through 5 live (Comms History, Strategy Oversight, Strategy Dev, Knowledge Base + KB Verification, and Brand/Property Entity Layer), the May 6 architecture diagram is end-to-end wired and the relational entity layer underneath it is also in place. Future work is structural extensions on top of that base:

- **Order 5b — Oversight Agent sees `ENTITY_PORTFOLIO_CONTEXT`.** The locked §3 system prompt for the Strategy Oversight Agent enumerates source content as `{Strategy.md, prospect signal, Comms History}`. Extending it to add `ENTITY_PORTFOLIO_CONTEXT` requires a lockstep update to the Spec_Order_2 §3 verbatim text and the agent constant in one commit; the BP-5 generator rules direct the model to use portfolio facts to shape the angle rather than enumerate them in the body, so the gap is bounded but real.
- **Knowledge Base feeds the Outreach generator.** The Knowledge Base corpus is live for Ask DeepIntel synthesis; the next wiring step is the Outreach generator reading the corpus as additional grounding input alongside Strategy.md, Implementation.md, Comms History, and the entity portfolio. One-line addition to the Outreach system prompt, parallel to the Comms History rule from Order 1.
- **Order 6 — People and Relationship Intelligence.** Specced; depends on Order 5 being live (which it now is). Adds Person and Relationship as first-class entities and walks Brand → Property → Person graphs.
- **Real email send** via Gmail API (Phase 3 deliverable per Plan §5.4). The Send button currently writes to `comms_history` and `audit_log`; the next step wires the actual outbound.
- **Response and outcome tracking** that feeds reply rates and meeting-set rates back into Comms History so the Outreach generator can learn from what worked.
- **Few-shot tone pack pipeline.** Pull a sender's last month of sent email or roughly 20 example emails as few-shot examples for that sender's drafts. Closes Michael R's "must sound like me" voice requirement structurally rather than relying on the capability-grounding prompt alone.
- **HubSpot CRM integration.** Schema placeholders (`crm_links`, `crm_provider`, `crm_deal_id`) exist; the sync wiring is the build.
- **Strategy-Oversight to Strategy-Dev feedback loop.** Auto-suggesting Strategy.md edits when Oversight flags repeatedly fire on the same capability gap. Reviewer still gates approval; the Ops Team Member's draft starts pre-populated with what the system already knows is missing.
- **Activation assets curation UI.** The `sponsorship_activations` table from BP-1 is reserved on the Brand/Property detail pages; an admin curation surface for it ships in a follow-up.
- **Investor-side replication.** Today the engine runs on the client-acquisition side. Once the calibration is proven, the same flow replicates to investor outreach.

---

## Bottom line

The Revenue Engine is a learning, self-auditing, human-in-the-loop outreach system with a living strategic source-of-truth, a shared knowledge corpus, and a relational Brand/Property entity layer. Every claim is grounded by construction, every approval is recorded, every flagged drift is surfaced and resolvable, every regeneration preserves what came before, the canonical Strategy.md evolves through a versioned Reviewer-approved workflow, the Ask DeepIntel surface answers questions about the sponsorship business using cited and verified corpus material, and the Brand/Property entity layer turns every briefing item into a node in a brand's portfolio rather than a standalone card. The May 6 architecture diagram is end-to-end wired and the entity substrate is in place for People and Relationship Intelligence (Order 6).

---

*Source: Strategic_Revenue_Engine spec series (Orders 1 through 5) plus production deploy as of May 19, 2026.*
