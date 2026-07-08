APPROVED (Sam, 2026-07-07)

# Strategic Revenue Engine: People and Relationship Intelligence Layer

**Order:** 6 of N (build after Order 5 Brand and Property Entity Layer is live)
**Author:** Sam Shamber
**Date:** July 7, 2026 (original draft: May 19, 2026)
**Purpose:** Promote public decision-maker and warm-path intelligence from loose notes into a reviewed relationship graph that can help SportsBiz identify the right person, the right angle, and the right introduction path for a sponsorship prospect without inventing private or unsupported relationships.

This is a product spec. It describes what to build. Engineering decisions are the engineer's call.

---

## 0. Read these docs first

Before building anything, read the four canonical docs in this folder:

1. `Strategic_Revenue_Engine_Plan.md`
2. `Strategic_Revenue_Engine_Overview_for_Steve_v2.md`
3. `Strategic_Revenue_Engine_Deferred_Items.md`
4. `Strategic_Revenue_Engine_Prototype_Spec.md`

Plus the prior layers:

5. `Spec_Order_1_Comms_History_Layer.md`
6. `Spec_Order_2_Strategy_Oversight_Agent.md`
7. `Spec_Order_3_Strategy_Dev_Agent.md`
8. `Spec_Order_4_Knowledge_Base_Layer.md`
9. `Spec_Order_5_Brand_Property_Entity_Layer.md`

And the relevant existing code / schema:

- `supabase/migrations/0005_sales_intel_schema.sql` (`accounts`, `account_people`, `crm_links`, `item_account_links`)
- `supabase/migrations/0018_brand_property_entities.sql` through `0022_bp6_approve_deal_candidates.sql` (Brand, Property, Sponsorship, resolver queue, admin curation posture)
- `src/types/index.ts` (canonical TypeScript types)
- `src/lib/sponsorship-resolver.ts` (Order 5 BP-2 architecture pattern)
- `src/components/RevenueEngine.tsx` (prospect picker and artifact generation surface)
- `src/app/brand/[id]/page.tsx` (Brand detail page)

---

## 1. Purpose and scope

Order 5 made Brand, Property, and Sponsorship canonical. Order 6 adds the people layer that sits on top of that entity substrate.

Today `account_people` exists, but it is a minimal table: account, full name, title, LinkedIn URL, source URL, confidence, and the `public_profile_only` privacy posture. It can store a known decision-maker, but the app does not yet:

1. Resolve a prospect signal to the likely named decision-maker.
2. Store relationship edges between people.
3. Store relationship edges between a person and a company / brand / account.
4. Explain why a suggested warm path is grounded.
5. Put ambiguous people or relationship claims through admin review before canonical writes.

This layer introduces a reviewed relationship graph for public relationship intelligence:

- **Person profile assembly:** public current role metadata, public city or region when source-stated, board/advisor roles, and manual-admin contractor role metadata for known `account_people`.
- **Relationship edges:** person-to-person and person-to-company edges with explicit source provenance per edge.
- **Matcher agent:** walks `account_people` and public source snippets to resolve prospect signals to named decision-makers.
- **Warm-path surfaces:** a "Warm paths to this prospect" panel in Revenue Engine and on Brand detail pages.
- **Admin gate:** candidate people and relationship claims land in a review queue before canonical `account_people` or `relationships` writes.

Out of scope for v1:

- Private email scraping for relationship discovery.
- Contact-detail enrichment beyond public profile URLs and public role metadata.
- Autonomous writing of canonical people rows from the LLM.
- Relationship strength scoring based on private communications volume.
- Automated LinkedIn collection, vendor data, and user-provided exports. Admin-typed public LinkedIn profile URLs already stored on `account_people.linkedin_url` are allowed as pointers.

---

## 2. Schema additions and extensions

The schema must preserve the privacy posture from migration `0005`: public profile metadata only, service-role writes, RLS from birth, and no contact data unless there is a reviewed public source and an explicit retention policy.

### 2.1 Extensions to `account_people`

Extend the existing `account_people` table rather than replacing it. Required new concepts (engineer chooses exact column types):

- `canonical_full_name` or normalized name field for deterministic deduplication while preserving the display name.
- `aliases` for public name variants, maiden names when publicly relevant, initials, and common abbreviations.
- `current_title` separate from the existing `title` if the migration keeps `title` as a backward-compatible display field.
- `department` / functional area enum: `marketing`, `partnerships`, `sponsorships`, `brand`, `media`, `procurement`, `executive`, `agency`, `investor_relations`, `other`.
- `seniority` enum: `c_suite`, `evp_svp`, `vp`, `director`, `manager`, `advisor`, `board`, `contractor`, `other`.
- `public_city` and `public_region` nullable, only when explicitly stated in the cited public source.
- `profile_status` enum: `draft_candidate`, `review_pending`, `canonical`, `rejected`, `archived`.
- `resolution_status` enum: `admin_curated`, `auto_resolved_pending_review`, `auto_resolved_approved`, `manual_imported`, `rejected`.
- `primary_source_url` and `primary_source_label` separate from raw `source_url` so the UI can show a human-readable provenance line.
- `last_verified_at` timestamp, nullable. Canonical rows are expected to be re-verified every 12 months.
- `verified_by_persona_id` nullable FK to `profiles(user_id)`.
- `is_deleted` soft-delete flag.

The existing unique index on `(account_id, full_name, coalesce(title, ''))` is not enough once aliases, title changes, and career history exist. Add a partial unique invariant for non-deleted canonical people scoped by account and normalized name. Candidate rows can duplicate while pending review; canonical rows cannot.

### 2.2 `relationships` table

Create a new canonical `relationships` table. This is the load-bearing graph table.

Required concepts:

- Stable relationship ID.
- `relationship_kind` enum with v1 values:
  - Person-person: `worked_with`, `reports_to`, `former_colleague`, `board_overlap`, `advisor_to`, `introduced_by`, `public_event_overlap`.
  - Person-company: `current_employee`, `former_employee`, `board_member`, `advisor`, `contractor`, `agency_of_record_contact`, `investor`, `public_spokesperson`, `decision_maker_for`.
  - Deferred from v1: `education_overlap`, `alumni_of`, `contractor_to`, and `agency_contact_for`.
- `subject_person_id` required FK to `account_people`.
- Exactly one object target:
  - `object_person_id` for person-person edges, or
  - `object_account_id` for person-company edges against `accounts`, with optional `object_brand_id` when the account maps to an Order 5 `brands` row.
- Optional `object_property_id` only when the person relationship is to a sports property rather than a brand account, e.g. board member of a team or advisor to a league property.
- `direction` enum: `directed`, `undirected`. `reports_to`, `advisor_to`, and `decision_maker_for` are directed. `former_colleague`, `board_overlap`, and `public_event_overlap` are undirected.
- `status` enum: `review_pending`, `canonical`, `rejected`, `archived`.
- `resolution_status` enum: `admin_curated`, `auto_resolved_pending_review`, `auto_resolved_approved`, `manual_imported`, `rejected`.
- `relationship_strength` enum or score, but only as a source-grounded descriptor: `explicit`, `strong_public`, `weak_public`. No private inferred strength in v1.
- `start_date`, `end_date`, and `is_current` nullable. Dates stay null unless the source provides them.
- `source_url` required.
- `source_label` required, e.g. "company leadership page", "press release", "SEC filing", "conference speaker page", "CRM note".
- `source_published_at` nullable.
- `source_accessed_at` required.
- `source_quote` short excerpt or normalized evidence snippet. Keep this short enough for copyright-safe audit and display use.
- `source_hash` or equivalent normalized evidence fingerprint for dedup.
- `confidence` numeric 0 to 1.
- `resolver_used_llm` boolean.
- `resolver_correlation_id` nullable for machine-generated candidates.
- `created_by_persona_id`, `reviewed_by_persona_id`, `reviewed_at`, `created_at`, `updated_at`.
- `is_deleted` soft-delete flag.

Every edge carries its own provenance. Do not rely on the person's profile source to prove a separate relationship edge. A person can be canonical without any warm-path relationships; a relationship can be rejected without rejecting the person.

### 2.3 Person-person and person-company edge invariants

DB constraints must enforce the shape, not just application code:

- Exactly one object target is populated: `object_person_id` XOR `object_account_id` / `object_brand_id` / `object_property_id` according to the edge class.
- `subject_person_id` cannot equal `object_person_id`.
- Person-person edges use `object_person_id`; person-company edges use `object_account_id` or `object_brand_id`; property-role edges use `object_property_id`.
- `relationship_kind` must be compatible with the object class. `former_colleague` cannot target a company; `current_employee` cannot target a person.
- `confidence` is between 0 and 1.
- `source_url`, `source_label`, and `source_accessed_at` are required for every non-rejected row.
- Canonical rows are unique by normalized subject, object, relationship kind, and source hash for non-deleted rows. If a second source supports the same edge, add provenance through an edge-source table or append-only provenance sibling, not by duplicating the canonical edge.
- If the design uses a sibling `relationship_sources` table, that table must be append-only. Existing source IDs cannot be removed on update.

### 2.4 Review queue

Create a `relationship_review_queue` table parallel to Order 5's `resolver_review_queue`.

Required concepts:

- Source input: `source_item_id`, `candidate_deal_id`, `candidate_brand_id`, `candidate_account_id`, or `manual_upload_id` as nullable source references with a DB-level "at least one source context" check.
- Candidate person fields: full name, title, account, LinkedIn/public profile URL, source URL, profile claims, confidence.
- Candidate relationship fields: subject person, object person/account/brand/property, relationship kind, evidence snippet, confidence.
- LLM fields: whether fallback was invoked, rationale, refusal reason, candidate IDs considered, confidence band.
- Review lifecycle: `pending`, `approved`, `rejected`, `needs_more_evidence`, `auto_linked_audit_only` if a later PR allows narrow deterministic links.
- Reviewer stamps: `reviewed_by_persona_id`, `reviewed_at`.
- Correlation ID for tracing the resolver run.

Approval must be a transactional RPC, like `admin_approve_review_row`: lock the pending row, validate source evidence, validate soft-delete state on target people / accounts / brands / properties, write canonical rows, write audit, and flip the queue row in one transaction.

---

## 2.5 The relationship-resolution system prompt (verbatim, locked)

The relationship resolver's LLM fallback uses this system prompt verbatim. Same locked-prompt discipline as Orders 1, 2, 3, 4, and 5. If this prompt changes, update this spec and the agent constant in the same commit.

> You are the SportsBiz Relationship Resolver. You read one prospect signal, a candidate set of existing account_people rows, candidate Brand / Account / Property rows, and source evidence snippets gathered by deterministic search. Your job is to decide whether the evidence supports a named decision-maker match and/or a public relationship edge. Return structured JSON only.
>
> Hard rules:
>
> - Output is a JSON object with the exact shape: `{ "person_match": { "person_id": "<id or null>", "candidate_name": "<name or null>", "confidence": 0..1, "confidence_band": "high" | "medium" | "low" | "refuse", "rationale": "<one sentence>", "source_url": "<url or null>" }, "relationship_edge": { "relationship_kind": "<kind or null>", "subject_person_id": "<id or null>", "object_person_id": "<id or null>", "object_account_id": "<id or null>", "object_brand_id": "<id or null>", "object_property_id": "<id or null>", "confidence": 0..1, "confidence_band": "high" | "medium" | "low" | "refuse", "rationale": "<one sentence>", "source_url": "<url or null>", "evidence_quote": "<short quote or null>" }, "refusal_reason": "<reason or null>" }`. No prose outside the JSON.
> - Use only the provided source evidence snippets and candidate rows. Do not use training-data memory, general web knowledge, or assumptions about a person's network.
> - A high-confidence person match requires an exact or alias name match plus at least one corroborating public fact from the evidence, such as employer, title, role, public profile URL, or source account. High confidence is 0.85 to 1.0.
> - Medium confidence is 0.70 to 0.84 and means the evidence probably refers to the candidate but needs admin review before any canonical write.
> - Low confidence is below 0.70 and must be queued for review or refused; it must never auto-write canonical `account_people` or `relationships`.
> - Return `confidence_band: "refuse"` and set `refusal_reason` when the evidence does not explicitly name the person, does not name the relationship, names multiple plausible people, conflicts across sources, relies on private or non-public information, asks you to infer a relationship from shared geography or school alone, or would require guessing contact details.
> - Do not infer relationships that are not present in the source data. A shared employer, school, conference, agency, city, board, or property is not a relationship unless the source explicitly states the relevant role or connection.
> - For person-company edges, the source must explicitly support the person's role at the company, brand, account, or property. Do not convert a sponsorship between a Brand and Property into a relationship between two people unless the source names the people and their roles.
> - For person-person edges, the source must explicitly support the connection between the named people. Do not infer that two executives know each other because they worked at the same company unless the source says they overlapped in a role, worked together, reported to each other, served on the same board, appeared together, or had another stated connection.
> - Evidence must be public or explicitly admin-curated CRM context. Do not output private emails, phone numbers, home addresses, personal social handles, family relationships, or any sensitive personal information.
> - The `rationale` must cite exact tokens from the provided evidence. Generic rationales like "same company" or "likely decision-maker" are not acceptable.
> - Never invent IDs. If none of the provided candidates fits, return null IDs and explain the refusal or low-confidence rationale.

---

## 3. Matcher agent behavior

The matcher mirrors the Order 5 BP-2 sponsorship resolver architecture: deterministic matching first, LLM fallback only for ambiguity, review queue for unsafe decisions, audit on every run.

### 3.1 Inputs

The matcher can run from four starting points:

1. A new `items` row or prospect signal tied to an account / brand / property.
2. A Revenue Engine prospect selected by a user.
3. A Brand detail page warm-path refresh.
4. An admin-triggered backfill over existing `account_people`.

Inputs include:

- Prospect signal headline, summary, source URL, source category, and published date.
- Existing `account_people` rows for the linked account and related brand account.
- Existing Brand, Property, Sponsorship, Account, Deal, and Comms History context when available.
- Public source snippets gathered by deterministic source adapters that have passed ToS review.
- Admin-curated CRM context when available and explicitly marked as CRM-sourced.

Automated ingestion admits only employees at director-and-up seniority plus board and advisor roles: `c_suite`, `evp_svp`, `vp`, `director`, `board`, and `advisor`. Manager, contractor, and other seniority values are manual-admin only in v1.

### 3.2 Heuristic pass

Before any LLM call, the resolver:

- Normalizes names, aliases, domains, titles, and account / brand names.
- Exact-matches known `account_people` by full name + account.
- Alias-matches known people by public profile URL and normalized name.
- Matches public role language against controlled relationship kinds.
- Looks for explicit decision-maker phrases, e.g. "Chief Marketing Officer", "SVP Partnerships", "Head of Sponsorships", "agency of record", "board member", "advisor".
- Applies the v1 seniority filter before queueing machine-generated candidates: director-and-up employees plus board and advisor roles only.
- Drops weak signals where the source only says a company did something and names no person.

High-confidence deterministic matches write only to the audit surface in v1 unless they are already canonical rows being re-linked to a source. New people or new relationships still require admin review.

### 3.3 LLM fallback

The LLM fallback runs only when:

- Multiple existing people are plausible.
- The source names a person but the account / title match is partial.
- The source supports a relationship kind but deterministic parsing cannot classify it.
- The source may identify a decision-maker but evidence is too nuanced for rules alone.

The prompt stack follows Order 5:

1. Cached global `SYSTEM_PROMPT` from `src/lib/claude.ts`.
2. Locked verbatim §2.5 relationship-resolver prompt.
3. Additive task-scoping user prompt with candidates and evidence snippets.

The fallback returns JSON only. Parse failure, timeout, provider error, or schema validation failure means no canonical write and a review-queue row with error status if the source context is still useful.

### 3.4 Review queue and canonical writes

Ambiguity goes to `relationship_review_queue`.

- New `account_people` rows from public sources are candidates until approved.
- New relationship edges are candidates until approved.
- A reviewer can approve the person, approve the relationship, approve both, reject both, or mark needs more evidence.
- Approval is transactional and audit-backed.
- Rejection preserves the queue row for forensic analysis.

The matcher may re-run on the same source. Idempotency must be DB-backed with partial unique indexes so duplicate cron runs, backfills, and manual refreshes cannot create duplicate pending rows or duplicate canonical edges.

---

## 4. Surfaces

### 4.1 Revenue Engine: "Warm paths to this prospect"

Add a panel to the Revenue Engine prospect view after the prospect is selected and before generation:

```
+---------------------------------------------------------------+
| Warm paths to this prospect                                    |
|                                                               |
| 1. Dave -> Jane Smith -> Capital One brand team                |
|    Evidence: Jane Smith listed as SVP Partnerships             |
|    Source: Capital One leadership page                         |
|    Status: reviewed                                            |
|                                                               |
| 2. SportsBiz -> Agency AOR -> Brand decision-maker             |
|    Evidence: Agency named as AOR in sponsorship announcement   |
|    Source: PR Newswire, May 2026                               |
+---------------------------------------------------------------+
```

Panel rules:

- Show only reviewed canonical people and relationships by default.
- Admin/reviewer users may toggle "include pending candidates" for curation.
- Every displayed path must show source provenance for each edge.
- Paths are ranked by explicitness first, recency second, and relationship strength third.
- The panel is read-only for non-admins.
- Reviewed CRM context may render only through fixed templates, never free text from private notes.
- The Implementation and Outreach generators may receive reviewed warm-path context as structured input, but the Outreach generator must not state a relationship in the email unless the reviewer approves the draft and the relationship is source-grounded.

### 4.2 Brand detail page

Add a "People and warm paths" section to `/brand/[id]`:

- Known decision-makers tied to the Brand / Account.
- Board members, advisors, contractors, and AOR contacts in v1 only if public and reviewed.
- Warm paths from SportsBiz personas or known CRM owners when those relationships are admin-curated.
- CRM-labeled relationships render through fixed templates only; any `source_quote` on a CRM-labeled edge must be admin-written.
- Recent unresolved candidates for admins.

The Brand page must not become a contact database. It is a provenance-first relationship intelligence view.

### 4.3 Admin review gating

Canonical `account_people` writes are gated:

- Auto-resolved candidate people write to `relationship_review_queue`, not canonical `account_people`.
- Admin approval creates or updates canonical `account_people`.
- Admin approval creates canonical `relationships`.
- Every canonical profile claim and edge claim has source provenance.
- Re-review is required when an old source is superseded or conflicts with a newer public source.

---

## 5. Hard rules

- **Public information only.** Store public profile information, public role metadata, public source URLs, and explicitly admin-curated CRM relationship context. Do not store private emails, personal phone numbers, home addresses, family data, private social handles, or sensitive personal information.
- **Allowed sources for v1.** Use manual admin entry, company or official pages (leadership pages, press releases, bios), SEC filings, reputable press already ingested by source agents, and conference or speaker pages. Do not use automated LinkedIn collection, vendor data, or user-provided exports. Admin-typed public LinkedIn profile URLs already stored on `account_people.linkedin_url` are allowed as pointers.
- **Explicit per-source provenance on every claim.** Every profile claim and every relationship edge must point to a source URL / source label / accessed timestamp. A person row's source does not prove a separate relationship edge.
- **No inference of relationships not present in source data.** Shared employer, school, city, conference, brand, property, or sponsorship category is not a relationship by itself. The source must state the connection or role.
- **Admin approval before canonical writes.** Automated systems can propose, queue, and audit. Canonical `account_people` and `relationships` writes require admin-role approval in v1; reviewer-role users can read and flag only.
- **No contact-detail enrichment in v1.** Public profile URLs are allowed. Email, phone, and direct-message handles are out of scope unless Sam approves a separate privacy and retention spec.
- **No automated LinkedIn collection.** Admin-typed public LinkedIn profile URLs already stored on `account_people.linkedin_url` are allowed as pointers; automated LinkedIn collection, vendor data, and user-provided exports are out of scope for v1.
- **No silent overwrites.** New evidence appends provenance or creates a new reviewed claim. It does not erase older evidence without audit.
- **Retention and deletion.** Store the minimum public data needed: name, title or role, organization links, source URL / label / accessed timestamp, evidence quotes capped at 300 characters, and public city / region only when stated in the cited source. Rejected queue rows purge PII after 90 days while retaining a non-PII tombstone of `source_hash` plus correlation ID. Canonical rows track `last_verified_at` and are expected to be re-verified every 12 months. Admins can hard-delete people or relationships at any time; edges cascade and audit keeps metadata only.
- **EU-person review.** Any EU-person ingestion requires counsel review or a US-scoped implementation before launch.
- **Fail closed on ambiguity.** If a matcher cannot tell which person or relationship is supported, queue it or refuse it. Do not guess.

---

## 6. Migration plan

The latest live migration before this order is `0023_cron_runs.sql`. Order 6 starts at `0024`.

1. **0024_people_relationship_schema.sql**
   - Extend `account_people`.
   - Add `relationships`.
   - Add optional profile-claim / relationship-source sibling tables if needed for multi-source provenance.
   - Add `relationship_review_queue`.
   - Enable RLS from birth on every new table.
   - Add service-role policies only, matching Order 5's admin-mediated pattern.

2. **0025_people_relationship_invariants.sql**
   - Add partial unique indexes for canonical people and canonical relationships.
   - Add XOR object-target checks.
   - Add relationship-kind compatibility checks.
   - Add confidence bounds.
   - Add append-only provenance triggers.
   - Add soft-delete guards and updated_at triggers.

3. **0026_people_relationship_admin_approval.sql**
   - Add transactional approve / reject RPCs.
   - Approval locks pending review rows.
   - Approval validates target rows are not soft-deleted.
   - Approval writes canonical people / relationships, audit_log, and review status in one transaction.
   - Reject writes audit_log and flips status in one transaction.

4. **0027_people_relationship_backfill_controls.sql**
   - Add bounded backfill run tracking if the existing cron/audit shape is insufficient.
   - Add idempotency keys for source-context scans.
   - Keep backfill queue-only; historical data never auto-promotes to canonical.

Required DB posture:

- RLS enabled in the same migration that creates each table.
- Append-only audit for relationship provenance.
- Partial-unique invariants in the DB, not only application code.
- No new table readable or writable by anon clients directly.
- Service-role writes only through API routes that re-check role and lifecycle.

---

## 7. Sub-PR breakdown

### P6-1 - schema + types

Adds `account_people` extensions, `relationships`, review queue, RLS, TypeScript types, and DB invariants.

Gate:

- Fresh migration chain applies from `0001` through `0024+`.
- RLS is enabled from birth.
- Partial unique invariants prevent duplicate canonical people / edges.
- No UI, no resolver, no behavior change.

### P6-2 - relationship resolver agent

Adds server-side resolver with heuristic-first matching and locked §2.5 LLM fallback.

Gate:

- Prompt constant matches §2.5 verbatim.
- Heuristic-only path works without LLM.
- LLM parse failure queues or refuses; it never writes canonical rows.
- Audit records candidate IDs, confidence bands, refusal reasons, and correlation IDs.

### P6-3 - admin review surface

Adds People / Relationship review UI for admins.

Gate:

- Approve / reject paths call transactional RPCs.
- Admin can override candidate person or edge target before approval.
- Non-admins cannot see the review surface.
- Rejected rows stay visible in history.

### P6-4 - Revenue Engine warm-path panel

Adds the "Warm paths to this prospect" panel and passes reviewed warm-path context into the generator input stack.

Gate:

- Default view shows reviewed canonical relationships only.
- Every displayed path includes source provenance.
- Outreach does not automatically send or state unreviewed relationship claims.
- Existing prospect picker behavior is unchanged when no warm path exists.

### P6-5 - Brand detail people section

Adds the Brand detail page people / warm-path section.

Gate:

- Soft-deleted people and relationships do not render.
- Pending candidates render only for admin/reviewer roles.
- Source provenance is visible per edge.
- Brand page remains useful with zero people data.

### P6-6 - bounded backfill

Adds admin-triggered bounded backfill over existing `account_people`, Brand-linked accounts, and recent prospect signals.

Gate:

- Backfill is queue-only.
- Batch size and scanned count are bounded.
- Re-running the backfill is idempotent.
- Historical candidates require admin approval.

### P6-7 - generator and oversight grounding update

Adds reviewed relationship context as an optional grounding input to Implementation, Outreach, and Oversight.

Gate:

- Relationship context is omitted when no reviewed paths exist.
- Outreach generator rules forbid inventing or overstating warm paths.
- Oversight Agent treats relationship claims as source content only when they came from reviewed relationship context.
- Any locked prompt updates happen in spec + code in the same commit.

---

## 8. Resolved decisions (Sam, 2026-07-07)

1. **Allowed sources.** v1 allows manual admin entry; company or official pages such as leadership pages, press releases, and bios; SEC filings; reputable press already ingested by source agents; and conference or speaker pages. Automated LinkedIn collection, vendor data, and user-provided exports are not allowed. Admin-typed public LinkedIn profile URLs in existing `account_people.linkedin_url` are allowed as pointers.
2. **Role scope.** v1 includes employees at director-and-up seniority plus board members and advisors. Automated ingestion admits only `c_suite`, `evp_svp`, `vp`, `director`, `board`, and `advisor`. Manager, contractor, and other roles are manual-admin only. `contractor_to` and `agency_contact_for` are deferred relationship kinds; AOR remains entity-level on brands.
3. **PII retention and deletion.** v1 stores minimum public data only: name, title or role, organization links, source URL / label / accessed timestamp, evidence quotes capped at 300 characters, and public city / region only when stated in the cited source. Rejected queue rows purge PII after 90 days and retain only a non-PII tombstone of `source_hash` plus correlation ID. Canonical rows track `last_verified_at` with a 12-month re-verification expectation. Admin hard-delete is allowed anytime, cascades edges, and leaves audit metadata only.
4. **Education and career history.** `public_education` and `career_history` are removed from `account_people` v1. `education_overlap` and `alumni_of` are removed from the v1 `relationship_kind` set. School-rooted relationships can appear only as explicit admin-curated edges of other allowed kinds.
5. **CRM context.** v1 CRM means internal tables only: `comms_history`, `deals`, and owner recommendations. HubSpot waits until Order 9. CRM edges render with fixed templates only, never free text from notes. `source_quote` on CRM-labeled edges must be admin-written, and CRM edges pass through the same review queue.
6. **Approver.** Admin-role users approve or reject canonical people and relationships in v1. Reviewer-role users can read and flag. A data-steward role is deferred until the Order 7 persona expansion.

---

*End of approved spec. Build after Order 5 is live and under the resolved public-source and PII retention posture above.*
