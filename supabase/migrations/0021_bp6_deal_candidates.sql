-- Migration 0021 — BP-6 deal-candidate backfill schema.
--
-- Per Spec_Order_5 §4: "Existing Deals are not migrated automatically.
-- Each Deal gets a candidate Sponsorship link in the review queue.
-- Admin approval moves the link to canonical."
--
-- The BP-2 item-side path writes rows with source_item_id non-null and
-- candidate_brand_id / candidate_property_id derived from the resolver
-- heuristic + optional LLM. The BP-6 deal-side path writes rows with
-- candidate_deal_id non-null instead — the deal already carries an
-- account_id which deterministically picks the candidate brand (via
-- brands.account_id), and the property comes from the same heuristic
-- match against the deal name.
--
-- Posture is additive only. No existing items, deals, sponsorships, or
-- review_queue rows are touched. The new column is nullable so prior
-- rows remain valid. A defensive CHECK ensures every queue row has
-- SOMETHING (source_item_id or candidate_deal_id) — that's the
-- invariant the admin curation UI relies on to render the row.

alter table resolver_review_queue
  add column if not exists candidate_deal_id uuid references deals(id) on delete set null;

-- Defensive: every queue row must carry at least one source identifier.
-- BP-2 rows have source_item_id; BP-6 rows have candidate_deal_id.
-- A row with NEITHER would be unreviewable and is rejected by check.
alter table resolver_review_queue
  drop constraint if exists resolver_review_queue_has_source_check;
alter table resolver_review_queue
  add constraint resolver_review_queue_has_source_check
  check (source_item_id is not null or candidate_deal_id is not null);

create index if not exists resolver_review_queue_deal_idx
  on resolver_review_queue(candidate_deal_id)
  where candidate_deal_id is not null;

-- At most ONE machine-written row per deal, regardless of pending /
-- auto_linked status. Mirrors the round-2 important #2 invariant on
-- the item side (resolver_review_queue_one_machine_decision_per_item):
-- a partial unique index scoped to the not-yet-reviewed lifecycle
-- statuses prevents concurrent BP-6 runs from inserting duplicates for
-- the same deal. Approved / rejected rows accumulate freely so the
-- admin can re-run the backfill if the first pass rejected.
create unique index if not exists resolver_review_queue_one_machine_decision_per_deal
  on resolver_review_queue(candidate_deal_id)
  where candidate_deal_id is not null
    and review_status in ('pending', 'auto_linked');
