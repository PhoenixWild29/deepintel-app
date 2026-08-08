-- 0048_payments_rights_resolution.sql
-- Complete deterministic entity resolution for the three seeded payments
-- signals without rewriting ambush_categories or creating a duplicate Property.
--
-- Accepted limitation: sponsorship exclusivity is edition-specific in reality.
-- AB InBev and Visa hold rights to the 2026 tournament, not to the FIFA World
-- Cup in perpetuity. Aliasing "FIFA World Cup 2026" onto the edition-agnostic
-- canonical Property means a future 2030 rights record on the same Property
-- would be indistinguishable from a 2026 record, and 2026-era activity could be
-- graded against a future edition's exclusives. The correct long-term model is
-- edition-specific Property children under a tournament parent, using the
-- existing properties.parent_property_id column. That model is deferred, not
-- overlooked.

-- Append the approved edition alias once. Preserve the canonical name and every
-- existing alias. The shared resolver already treats Property aliases as
-- deterministic entity-resolution candidates.
update properties
set aliases = coalesce(aliases, '{}'::text[]) || array['FIFA World Cup 2026']::text[]
where lower(canonical_name) = lower('FIFA World Cup')
  and is_deleted = false
  and not exists (
    select 1
    from unnest(coalesce(aliases, '{}'::text[])) as existing_alias
    where lower(existing_alias) = lower('FIFA World Cup 2026')
  );

-- PayPal is the third real ambusher in the seeded payments category. Its
-- official corporate site is the identity citation. Existing live rows win;
-- reruns do not duplicate or overwrite them.
insert into brands (
  canonical_name, aliases, vertical, public_website, notes
)
select
  'PayPal', '{}'::text[], 'financial_services',
  'https://about.pypl.com/about-us/default.aspx',
  'Corporate identity cited from PayPal official About Us page'
where not exists (
  select 1
  from brands
  where lower(canonical_name) = lower('PayPal')
    and is_deleted = false
);

-- One idempotent, metadata-only audit marker for the approved data correction.
insert into audit_log (agent_id, tool, args, result_hash, security_flags)
select
  'rights_admin',
  'complete_payments_rights_resolution',
  jsonb_build_object(
    'migration', '0048',
    'property', 'FIFA World Cup',
    'alias_added', 'FIFA World Cup 2026',
    'brand_added', 'PayPal',
    'brand_source_url', 'https://about.pypl.com/about-us/default.aspx',
    'edition_model_caveat',
      'Edition-specific Property children using parent_property_id are deferred'
  ),
  'payments_rights_resolution_0048',
  '{}'::text[]
where not exists (
  select 1
  from audit_log
  where result_hash = 'payments_rights_resolution_0048'
);
