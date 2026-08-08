-- 0047_rights_admin_curation.sql
-- Cited FIFA World Cup rights records for the three approved Ambush Radar
-- categories. Existing category labels and the existing confusion grade are
-- untouched. The only existing-row writes use the additive columns from 0045,
-- plus the explicitly approved Budweiser parent link when it is still null.

create extension if not exists pgcrypto;

-- Real canonical entities required by the curated contracts. Existing live
-- rows win; reruns neither duplicate nor overwrite them.
insert into properties (
  canonical_name, aliases, property_kind, sport_category, geography,
  public_website, notes
)
select
  'FIFA World Cup', array['World Cup'], 'event', 'soccer', 'Global',
  'https://www.fifa.com/en/tournaments/mens/worldcup/canadamexicousa2026',
  'Canonical property used by the cited FIFA World Cup 2026 rights records'
where not exists (
  select 1 from properties
  where lower(canonical_name) = lower('FIFA World Cup') and is_deleted = false
);

insert into brands (canonical_name, aliases, vertical, public_website)
select seed.canonical_name, seed.aliases, seed.vertical, seed.public_website
from (values
  ('Anheuser-Busch InBev', array['AB InBev']::text[], 'beverages', 'https://www.ab-inbev.com/'),
  ('Budweiser', array[]::text[], 'beverages', 'https://www.budweiser.com/'),
  ('Visa', array[]::text[], 'financial_services', 'https://www.visa.com/'),
  ('adidas', array['Adidas']::text[], 'apparel', 'https://www.adidas.com/')
) as seed(canonical_name, aliases, vertical, public_website)
where not exists (
  select 1 from brands
  where lower(canonical_name) = lower(seed.canonical_name) and is_deleted = false
);

-- Approved identity relation. Never replaces an existing parent assertion.
update brands child
set parent_brand_id = parent.id
from brands parent
where lower(child.canonical_name) = lower('Budweiser')
  and lower(parent.canonical_name) = lower('Anheuser-Busch InBev')
  and child.is_deleted = false and parent.is_deleted = false
  and child.parent_brand_id is null;

insert into rights_holders (
  canonical_name, aliases, holder_kind, country, region, public_website, notes
)
select
  'FIFA', array['Federation Internationale de Football Association'],
  'governing_association', 'Switzerland', 'Global', 'https://www.fifa.com/',
  'World football governing association and FIFA World Cup organiser'
where not exists (
  select 1 from rights_holders
  where lower(canonical_name) = lower('FIFA') and is_deleted = false
);

insert into property_rights (
  property_id, rights_holder_id, role, is_primary,
  source_url, source_label, source_accessed_at
)
select
  property.id, holder.id, 'governing_association', true,
  'https://inside.fifa.com/en/organisation/divisions/world-cup',
  'FIFA World Cup Division', '2026-08-07T00:00:00Z'::timestamptz
from properties property
join rights_holders holder on lower(holder.canonical_name) = lower('FIFA')
  and holder.is_deleted = false
where lower(property.canonical_name) = lower('FIFA World Cup')
  and property.is_deleted = false
  and not exists (
    select 1 from property_rights edge
    where edge.property_id = property.id
      and edge.rights_holder_id = holder.id
      and edge.role = 'governing_association'
      and edge.is_deleted = false
  );

-- Preserve existing active contract rows. Add one only where the graph has no
-- active row for that contracting brand and property (adidas is rumored today,
-- so its cited active supplier record is additive rather than a status rewrite).
insert into sponsorships (
  brand_id, property_id, designation, designation_text,
  sponsorship_category, status, source_item_ids,
  is_category_exclusive, exclusive_category, territory,
  exclusivity_source_url, exclusivity_source_label,
  exclusivity_source_accessed_at
)
select
  brand.id, property.id, seed.designation, seed.designation_text,
  seed.sponsorship_category, 'active', '{}'::uuid[],
  seed.is_exclusive, seed.exclusive_category, null,
  seed.source_url, seed.source_label, '2026-08-07T00:00:00Z'::timestamptz
from (values
  ('Anheuser-Busch InBev', 'official_partner', 'Official Beer Sponsor',
    'category_exclusivity', true, 'beer',
    'https://inside.fifa.com/tournament-organisation/commercial/media-releases/fifa-announces-ab-inbev-as-official-beer-sponsor-of-fifa-womens-world-cup-2023',
    'FIFA: AB InBev official beer sponsor through FIFA World Cup 2026'),
  ('Visa', 'official_partner', 'Official Payment Technology Partner',
    'category_exclusivity', true, 'financial_services',
    'https://www.visa.com.sg/about-visa/newsroom/media-kits/fifa.html',
    'Visa FIFA media kit: exclusive financial services category'),
  ('adidas', 'official_supplier', 'Official Supplier',
    'supplier', false, 'apparel',
    'https://inside.fifa.com/tournament-organisation/partners/adidas',
    'FIFA partner profile: adidas official supplier')
) as seed(
  brand_name, designation, designation_text, sponsorship_category,
  is_exclusive, exclusive_category, source_url, source_label
)
join brands brand on lower(brand.canonical_name) = lower(seed.brand_name)
  and brand.is_deleted = false
join properties property on lower(property.canonical_name) = lower('FIFA World Cup')
  and property.is_deleted = false
where not exists (
  select 1 from sponsorships current
  where current.brand_id = brand.id and current.property_id = property.id
    and current.status = 'active' and current.is_deleted = false
);

-- Fill only additive 0045 fields on one existing active record per curated
-- brand. Existing non-null category, territory, and citation facts win; this
-- migration does not erase or downgrade them. No designation, status,
-- source-item, value, or legacy field is renamed or reassigned.
with curated as (
  select * from (values
    ('Anheuser-Busch InBev', true, 'beer',
      'https://inside.fifa.com/tournament-organisation/commercial/media-releases/fifa-announces-ab-inbev-as-official-beer-sponsor-of-fifa-womens-world-cup-2023',
      'FIFA: AB InBev official beer sponsor through FIFA World Cup 2026'),
    ('Visa', true, 'financial_services',
      'https://www.visa.com.sg/about-visa/newsroom/media-kits/fifa.html',
      'Visa FIFA media kit: exclusive financial services category'),
    ('adidas', false, 'apparel',
      'https://inside.fifa.com/tournament-organisation/partners/adidas',
      'FIFA partner profile: adidas official supplier')
  ) as v(brand_name, is_exclusive, exclusive_category, source_url, source_label)
), targets as (
  select distinct on (brand.id)
    sponsorship.id, curated.is_exclusive, curated.exclusive_category,
    curated.source_url, curated.source_label
  from curated
  join brands brand on lower(brand.canonical_name) = lower(curated.brand_name)
    and brand.is_deleted = false
  join properties property on lower(property.canonical_name) = lower('FIFA World Cup')
    and property.is_deleted = false
  join sponsorships sponsorship on sponsorship.brand_id = brand.id
    and sponsorship.property_id = property.id
    and sponsorship.status = 'active' and sponsorship.is_deleted = false
  order by brand.id, sponsorship.created_at, sponsorship.id
)
update sponsorships sponsorship
set is_category_exclusive = sponsorship.is_category_exclusive or targets.is_exclusive,
    exclusive_category = coalesce(sponsorship.exclusive_category, targets.exclusive_category),
    exclusivity_source_url = coalesce(sponsorship.exclusivity_source_url, targets.source_url),
    exclusivity_source_label = coalesce(sponsorship.exclusivity_source_label, targets.source_label),
    exclusivity_source_accessed_at = coalesce(
      sponsorship.exclusivity_source_accessed_at,
      '2026-08-07T00:00:00Z'::timestamptz
    )
from targets
where sponsorship.id = targets.id
  and (
    (targets.is_exclusive and sponsorship.is_category_exclusive = false)
    or sponsorship.exclusive_category is null
    or sponsorship.exclusivity_source_url is null
    or sponsorship.exclusivity_source_label is null
    or sponsorship.exclusivity_source_accessed_at is null
  );

-- One idempotent, metadata-only audit marker for the curated batch.
insert into audit_log (agent_id, tool, args, result_hash, security_flags)
select
  'rights_admin', 'seed_fifa_world_cup_rights',
  jsonb_build_object('migration', '0047', 'property', 'FIFA World Cup',
    'contracting_brands', jsonb_build_array('Anheuser-Busch InBev', 'Visa', 'adidas')),
  'rights_admin_curation_0047', '{}'::text[]
where not exists (
  select 1 from audit_log where result_hash = 'rights_admin_curation_0047'
);
