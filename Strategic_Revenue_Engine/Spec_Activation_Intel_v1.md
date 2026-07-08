# Spec: Activation & Ambush Intelligence v1

**Status:** APPROVED for demo-week build (Sam, 2026-07-08). Driver: July 8 Steve meeting — activation tracking with the World Cup as the canonical example: "view commercial collateral, in-store promotions, and outdoor advertising for both sponsors and ambush marketers."
**Scale:** Deliberately small. One migration, one classifier extension, one UI panel, one review path. Build in one run (Run F of `docs/EXECUTION_PLAYBOOK_2026-07-08.md`).

## 1. Purpose

Order 5 created `sponsorship_activations` (per-asset activation rows under a sponsorship) but nothing populates or displays it, and it cannot represent the most commercially interesting case: a brand activating around a property it does NOT sponsor (ambush marketing). v1 makes activation signals visible per property and per brand, sponsor and non-sponsor alike.

## 2. Data model (migration 0028 or next free number)

New table `activation_signals` (do not overload `sponsorship_activations`, which stays reserved for confirmed contractual assets):

- id; `property_id` FK properties (required — activations are anchored to the property/event); `brand_id` FK brands (required).
- `sponsorship_id` nullable FK sponsorships — resolved automatically when an active/rumored sponsorship exists for (brand, property); NULL = non-sponsor activation.
- `is_ambush_candidate` boolean GENERATED or trigger-maintained: true when `sponsorship_id` is null. (An admin can later attach a sponsorship, flipping it.)
- `asset_kind` enum: `commercial_collateral`, `in_store_promotion`, `outdoor_advertising`, `broadcast_spot`, `digital_campaign`, `athlete_ambassador`, `event_presence`, `other`.
- `headline`, `summary` (≤500 chars), `source_item_id` nullable FK items, `source_url` required, `source_label` required, `source_accessed_at` required, `observed_at` nullable date.
- `status` enum: `review_pending`, `confirmed`, `rejected`, `archived`. Reviewer stamps (`reviewed_by_persona_id`, `reviewed_at`) required for `confirmed`/`rejected` via CHECK, mirroring Order 6 lifecycle discipline.
- `confidence` numeric 0..1; `classifier_used_llm` boolean; `correlation_id`.
- created/updated/is_deleted; RLS from birth, service-role only; partial unique on (property_id, brand_id, asset_kind, source-hash-or-item) for non-deleted rows to keep re-runs idempotent. Append-only audit via audit_log rows (no new trigger machinery needed).

## 3. Classification (extend, don't invent)

Extend the existing Order 5 sponsorship-resolver pass (`src/lib/sponsorship-resolver.ts` orchestration point in reasoner) with an activation classification step — heuristic-first: activation keyword families per asset_kind ("in-store", "billboard", "OOH", "pop-up", "TV spot", "campaign featuring", "ambassador", "fan zone" …) require BOTH a resolved brand AND a resolved property on the item. LLM fallback only when keywords fire but asset_kind is ambiguous — reuse the resolver's prompt-stack/timeout/JSON discipline; a small additive task block, NO new locked prompt in v1 (classification writes are review-gated, not canonical-autonomous). Writes: `activation_signals` rows with status `review_pending`; never touches `sponsorship_activations`.
Ambush logic: after brand+property resolution, look up active/rumored sponsorships for the pair; no match → `sponsorship_id` null → ambush candidate. Note in UI copy: "no known sponsorship on record," not an accusation.

## 4. Surfaces

- **Property page**: "Activations" panel (replaces the reserved stub): confirmed signals grouped sponsor vs. ambush-candidate, asset-kind chips, provenance line each; pending count visible to admins. This is the World Cup view: one property, everyone activating around it.
- **Brand page**: mirror panel scoped to the brand (where is this brand activating; which of it is ambush).
- **Review**: reuse Entity Admin — add an "Activations" tab (list pending, confirm/reject, optional attach-to-sponsorship dropdown). Admin-gated like the rest.
- **Deal metrics surfacing (same run)**: brand/property sponsorship rows display designation, status, term dates, and fees where present (fields exist since 0018); deals list shows term/end-date prominently. Display work only, no schema change.

## 5. Hard rules

Public sources only, provenance per row, review-gated confirmation, no autonomous canonical writes, ≤500-char summaries, no speculation about intent in generated copy ("ambush candidate" = factual absence of a recorded sponsorship). Locked prompts untouched.

## 6. Demo polish items (same run, small)

- Brand/property pages: replace any remaining placeholder copy in the activation area.
- Team Feed: activation-classified items get an "Activation" chip alongside entity badges.
- Seed path: admin ingest for 3–5 curated activation examples the night before the demo if live classification hasn't accumulated enough.

## 7. Gates

Migration applies on fresh chain; RLS from birth; classifier writes review_pending only; ambush flag correct for a seeded non-sponsor pair and flips when admin attaches a sponsorship; panels render with zero data; all standard build gates.
