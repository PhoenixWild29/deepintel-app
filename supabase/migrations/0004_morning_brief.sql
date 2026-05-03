-- Morning brief column on the existing briefings table.
--
-- The briefings table was created in 0001_init.sql with top_three_ids,
-- section_ids, and a (user_id, date) unique constraint. Until now the
-- table was unused — /api/briefing recomputed top items dynamically
-- from items per request.
--
-- This migration adds the morning_brief column and switches the API
-- to read briefings rows when present (fall back to live recompute
-- if the cron hasn't yet generated a brief for today).
--
-- Date semantics: `briefings.date` is **UTC date** of the cron run that
-- wrote the row. Each cron run upserts on (user_id, date_utc) so the
-- latest run of the UTC day overwrites with fresher signal. UTC chosen
-- over business-local because (a) we don't have a per-user timezone,
-- (b) the cron schedule itself is UTC (`0 */4 * * *`), so date math is
-- simplest if everything stays UTC.

alter table briefings add column if not exists morning_brief text;

-- Note: top_three_ids and section_ids already exist on the table.
-- The cron now populates them with the EXACT item IDs the brief was
-- written about, so the briefing UI renders cards from the same set
-- — eliminates the "brief says X, cards show Y" mismatch flagged in
-- the design review.
