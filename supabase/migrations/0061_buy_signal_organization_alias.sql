-- 0044_buy_signal_organization_alias.sql
-- Preserve the extracted organization surface form when a buy signal is
-- resolved to a canonical entity, or when canonical resolution is uncertain.

alter table if exists buy_signals
  add column if not exists organization_alias text;

comment on column buy_signals.organization is
  'Canonical organization name for newly resolved rows; null when unresolved.';

comment on column buy_signals.organization_alias is
  'Organization surface form extracted from the source; null when none was extracted.';
