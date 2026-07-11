-- 0031_curated_watchlist_dedup.sql
-- Workstream H: idempotency for human-curated watchlist observations.

create unique index if not exists relationship_review_queue_watchlist_observation_idx
  on relationship_review_queue(manual_upload_id)
  where manual_upload_id like 'watchlist:%';
