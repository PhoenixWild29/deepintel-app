-- Per-persona actions: an item's recommended action depends on who's reading it.
-- v0.1 stored a single ai_action per item, naming one persona ("Steve should...").
-- When the same item was relevant to multiple personas (persona_relevance had >1
-- entry), the non-primary personas saw the action addressed to someone else.
--
-- This migration replaces the single `ai_action text` column with an
-- `ai_actions jsonb` column shaped as { [persona_id]: "action..." }. The
-- Reasoner generates one entry per persona in persona_relevance.
--
-- Existing rows are backfilled by mapping the old single action to the primary
-- (first-listed) persona — so old briefings keep working until items roll out
-- of the briefing window naturally.

-- 1. Add the new column with empty-object default.
alter table items add column if not exists ai_actions jsonb default '{}'::jsonb;

-- 2. Backfill: take the old single action and attribute it to the primary
--    persona (persona_relevance[1] in Postgres 1-based array indexing).
update items
set ai_actions = jsonb_build_object(persona_relevance[1], ai_action)
where persona_relevance is not null
  and array_length(persona_relevance, 1) > 0
  and ai_action is not null
  and ai_action <> '';

-- 3. Drop the old column. Items that had no persona_relevance simply lose
--    the (orphaned) action — they wouldn't appear in any briefing anyway.
alter table items drop column if exists ai_action;
