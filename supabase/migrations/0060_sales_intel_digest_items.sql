-- 0060_sales_intel_digest_items.sql
-- Atomic first-appearance ledger for digest-backed item delivery.

alter table if exists sales_intel_digests
  add column if not exists included_item_ids uuid[] not null default '{}';

create or replace function sales_intel_digest_story_key(
  item_headline text,
  item_source_name text
)
returns text
language sql
immutable
as $$
  select trim(
    regexp_replace(
      lower(
        case
          when coalesce(item_source_name, '') <> ''
            and lower(right(trim(item_headline), length(trim(item_source_name)) + 3))
              = lower(' - ' || trim(item_source_name))
          then left(trim(item_headline), length(trim(item_headline)) - length(trim(item_source_name)) - 3)
          else trim(item_headline)
        end
      ),
      '[^a-z0-9]+',
      ' ',
      'g'
    )
  );
$$;

create table if not exists sales_intel_digest_items (
  digest_id uuid not null references sales_intel_digests(id) on delete cascade,
  item_id uuid not null references items(id) on delete cascade,
  story_key text not null,
  included_at timestamptz not null default now(),
  primary key (digest_id, item_id),
  unique (item_id)
);

create index if not exists sales_intel_digest_items_digest_idx
  on sales_intel_digest_items(digest_id);

create index if not exists sales_intel_digest_items_story_idx
  on sales_intel_digest_items(story_key);

alter table sales_intel_digest_items enable row level security;

drop policy if exists sales_intel_digest_items_service_role on sales_intel_digest_items;
create policy sales_intel_digest_items_service_role on sales_intel_digest_items
  for all to service_role using (true) with check (true);

-- Backfill only deterministic historical appearances. Rows without an exact
-- headline or canonical URL match remain unseen; the 72-hour recovery bound
-- makes any one-time redelivery effect finite.
with deterministic_matches as (
  select
    d.id as digest_id,
    array_agg(distinct i.id) as item_ids
  from sales_intel_digests d
  join items i on
    position(i.headline in d.markdown) > 0
    or (
      i.url is not null
      and position(to_jsonb(i.url)::text in d.item_provenance::text) > 0
    )
  group by d.id
)
update sales_intel_digests d
set included_item_ids = deterministic_matches.item_ids
from deterministic_matches
where d.id = deterministic_matches.digest_id
  and cardinality(d.included_item_ids) = 0;

insert into sales_intel_digest_items (digest_id, item_id, story_key, included_at)
select
  d.id,
  i.id,
  sales_intel_digest_story_key(i.headline, i.source_name),
  d.created_at
from sales_intel_digests d
cross join lateral unnest(d.included_item_ids) as included(item_id)
join items i on i.id = included.item_id
on conflict (item_id) do nothing;

create or replace function record_sales_intel_digest_items()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into sales_intel_digest_items (digest_id, item_id, story_key, included_at)
  select
    new.id,
    i.id,
    sales_intel_digest_story_key(i.headline, i.source_name),
    coalesce(new.created_at, now())
  from items i
  where i.id = any(new.included_item_ids)
  on conflict (item_id) do nothing;

  return new;
end;
$$;

drop trigger if exists sales_intel_digest_items_after_write on sales_intel_digests;
create trigger sales_intel_digest_items_after_write
  after insert or update of included_item_ids on sales_intel_digests
  for each row execute function record_sales_intel_digest_items();
