-- 0043_digest_item_provenance.sql
-- Additive factual provenance carried alongside the unchanged digest markdown.

alter table if exists sales_intel_digests
  add column if not exists item_provenance jsonb not null default '{}'::jsonb;
