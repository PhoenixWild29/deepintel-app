-- 0049_ambush_case_study_brands.sql
-- Add the two cited Brand registry rows needed to resolve the remaining seeded
-- Ambush Radar case-study signals. Bavaria uses the 19-value Brand vertical
-- "beverages" (not the exclusive-category refinement "beer"); the classifier
-- performs that refinement when it compares a signal with an exclusive deal.
-- This migration does not write signals or rights assessments.

-- Royal Swinkels' official portfolio identifies Bavaria as its beer brand.
-- PUMA's official corporate site identifies PUMA as a sports brand whose
-- products include apparel. Existing live rows win: reruns do not duplicate or
-- overwrite a non-deleted case-insensitive canonical-name match.
insert into brands (
  canonical_name, aliases, vertical, public_website, notes
)
select
  seed.canonical_name,
  '{}'::text[],
  seed.vertical,
  seed.source_url,
  seed.source_note
from (
  values
    (
      'Bavaria',
      'beverages',
      'https://royalswinkels.com/en/portfolio/beers-and-drinks/bavaria',
      'Corporate identity cited from Royal Swinkels official Bavaria portfolio page'
    ),
    (
      'Puma',
      'apparel',
      'https://about.puma.com/en',
      'Corporate identity cited from PUMA official corporate site'
    )
) as seed(canonical_name, vertical, source_url, source_note)
where not exists (
  select 1
  from brands existing
  where lower(existing.canonical_name) = lower(seed.canonical_name)
    and existing.is_deleted = false
);

-- One idempotent, metadata-only audit marker for the approved Brand curation.
insert into audit_log (agent_id, tool, args, result_hash, security_flags)
select
  'rights_admin',
  'seed_ambush_case_study_brands',
  jsonb_build_object(
    'migration', '0049',
    'brands', jsonb_build_array(
      jsonb_build_object(
        'canonical_name', 'Bavaria',
        'vertical', 'beverages',
        'source_url', 'https://royalswinkels.com/en/portfolio/beers-and-drinks/bavaria'
      ),
      jsonb_build_object(
        'canonical_name', 'Puma',
        'vertical', 'apparel',
        'source_url', 'https://about.puma.com/en'
      )
    )
  ),
  'ambush_case_study_brands_0049',
  '{}'::text[]
where not exists (
  select 1
  from audit_log
  where result_hash = 'ambush_case_study_brands_0049'
);
