-- 0007_profile_weights_investment.sql
-- Add per-persona source_weights for the new "investment" category
-- introduced by the sports-tech investment source. Without this, the
-- briefing-compute fallback default (0.5) applies to every persona,
-- which is fine but not as well-tuned as the existing buckets.
--
-- Steve (capital strategy + sports-tech narrative): high — 0.95
-- Jason (competitive AI/tech): high — 0.9
-- Dave (account-level relevance): medium — 0.6
-- Sarah (Wells Fargo focus): low — 0.3
--
-- Idempotent: re-running merges the same key, no duplicates created.

update profiles
set source_weights = source_weights || jsonb_build_object('investment', 0.95)
where user_id = 'steve';

update profiles
set source_weights = source_weights || jsonb_build_object('investment', 0.9)
where user_id = 'jason';

update profiles
set source_weights = source_weights || jsonb_build_object('investment', 0.6)
where user_id = 'dave';

update profiles
set source_weights = source_weights || jsonb_build_object('investment', 0.3)
where user_id = 'sarah';
