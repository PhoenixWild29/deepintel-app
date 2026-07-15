-- 0034_ambush_live_signals.sql -- AR-3 live detector storage.

alter table ambush_signals
  add column if not exists source_item_id uuid references items(id) on delete set null;

alter table ambush_signals
  alter column slug drop not null;

-- One live signal per source item and ambusher. Seed rows have no
-- source_item_id and are intentionally unaffected.
create unique index if not exists ambush_signals_item_ambusher_uidx
  on ambush_signals (source_item_id, lower(ambusher))
  where source_item_id is not null;
