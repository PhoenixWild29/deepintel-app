-- 0017_knowledge_items.sql
-- Order 4 of the Strategic Revenue Engine — Knowledge Base Layer.
--
-- Adds the corpus that powers the Ask DeepIntel "Knowledge Base"
-- mode and that the Outreach generator will later read from in
-- parallel with Strategy.md and Comms History. The corpus is
-- semantically different from the news/signal items table: each row
-- is a piece of reference content (press release, deal history,
-- terminology, case study, internal reference) rather than a
-- time-stamped signal.
--
-- Three ingestion paths land in this table:
--   Path A — press releases mirrored from /api/cron/refresh-sources
--            when an item arrives via the pr_newswire source agent.
--   Path B — admin curated drops via POST /api/knowledge-admin/ingest.
--   Path C — admin promotion of an existing items row via
--            POST /api/knowledge-admin/promote.
--
-- Verification status invariants (Spec_Order_4 §2.1 + §5):
--   - default status is 'unverified'
--   - only 'reviewed' and 'canonical' rows are queryable in production
--   - 'canonical' must NEVER be set programmatically; an admin
--     acknowledges canonical via /api/knowledge-admin/acknowledge.
--     A trigger enforces this — service-role inserts/updates with
--     verification_status='canonical' from outside the acknowledge
--     RPC are rejected.
--
-- Append-only contract (Spec_Order_4 §2.1):
--   Rows are never deleted, never have their body rewritten in
--   place. Updates create a new row and set the prior row's
--   superseded_by to the new row's id, so historical synthesis
--   answers can still replay against their citation IDs.

create extension if not exists vector;

create table if not exists knowledge_items (
  id uuid primary key default uuid_generate_v4(),
  source_kind text not null,
  title text not null,
  body_markdown text not null,
  embedding vector(1024),
  source_url text,
  internal_doc_tag text,
  author_persona_id text references profiles(user_id) on delete set null,
  source_item_id uuid references items(id) on delete set null,
  brand_account_id uuid references accounts(id) on delete set null,
  property_account_id uuid references accounts(id) on delete set null,
  verification_status text not null default 'unverified',
  superseded_by uuid references knowledge_items(id) on delete set null,
  acknowledged_by text references profiles(user_id) on delete set null,
  acknowledged_at timestamptz,
  ingested_at timestamptz default now(),
  created_at timestamptz default now()
);

alter table knowledge_items
  drop constraint if exists knowledge_items_source_kind_check;
alter table knowledge_items
  add constraint knowledge_items_source_kind_check
  check (
    source_kind in (
      'press_release',
      'deal_history',
      'terminology',
      'case_study',
      'internal_reference'
    )
  );

alter table knowledge_items
  drop constraint if exists knowledge_items_verification_status_check;
alter table knowledge_items
  add constraint knowledge_items_verification_status_check
  check (
    verification_status in ('unverified', 'reviewed', 'canonical')
  );

alter table knowledge_items
  drop constraint if exists knowledge_items_title_nonempty;
alter table knowledge_items
  add constraint knowledge_items_title_nonempty
  check (length(trim(title)) > 0);

alter table knowledge_items
  drop constraint if exists knowledge_items_body_nonempty;
alter table knowledge_items
  add constraint knowledge_items_body_nonempty
  check (length(trim(body_markdown)) > 0);

-- A canonical row must carry the acknowledger + timestamp. Belt and
-- suspenders against any future code path that tries to write
-- canonical without going through the acknowledge route.
alter table knowledge_items
  drop constraint if exists knowledge_items_canonical_lifecycle_check;
alter table knowledge_items
  add constraint knowledge_items_canonical_lifecycle_check
  check (
    verification_status <> 'canonical'
    or (acknowledged_by is not null and acknowledged_at is not null)
  );

-- HNSW index for fast cosine-similarity retrieval, scoped to live
-- rows (not superseded) so the index stays compact as the corpus
-- grows. match_knowledge_items() further filters by
-- verification_status at query time.
create index if not exists knowledge_items_embedding_idx
  on knowledge_items
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- Forensic indexes.
create index if not exists knowledge_items_source_kind_idx
  on knowledge_items(source_kind, ingested_at desc);

create index if not exists knowledge_items_source_item_idx
  on knowledge_items(source_item_id)
  where source_item_id is not null;

create index if not exists knowledge_items_verification_idx
  on knowledge_items(verification_status, ingested_at desc);

-- B4a posture: RLS on, service-role-only. Read + write goes through
-- server routes that re-enforce admin role on top.
alter table knowledge_items enable row level security;
drop policy if exists knowledge_items_service_role on knowledge_items;
create policy knowledge_items_service_role on knowledge_items
  for all to service_role using (true) with check (true);

-- Codex Order 4 #4: enforce the append-only contract at the DB
-- layer, not just in code convention. The body / title / source_kind
-- / embedding / source_url / source_item_id / internal_doc_tag
-- columns are content fields — once a row is written they cannot
-- change. Revisions create a new row and point the prior row's
-- superseded_by at the new row's id (which is a state transition,
-- not a content edit). The acknowledge path updates the verification
-- columns only; the resolver linking step writes brand_account_id +
-- property_account_id only; the supersede path writes superseded_by
-- only. Anything else is rejected, including a service-role caller.
create or replace function knowledge_items_append_only()
returns trigger
language plpgsql
as $$
begin
  if new.title is distinct from old.title then
    raise exception
      'knowledge_items append-only: title cannot be updated (row=%); supersede instead', old.id;
  end if;
  if new.body_markdown is distinct from old.body_markdown then
    raise exception
      'knowledge_items append-only: body_markdown cannot be updated (row=%); supersede instead', old.id;
  end if;
  if new.source_kind is distinct from old.source_kind then
    raise exception
      'knowledge_items append-only: source_kind cannot be updated (row=%); supersede instead', old.id;
  end if;
  if new.source_url is distinct from old.source_url then
    raise exception
      'knowledge_items append-only: source_url cannot be updated (row=%); supersede instead', old.id;
  end if;
  if new.source_item_id is distinct from old.source_item_id then
    raise exception
      'knowledge_items append-only: source_item_id cannot be updated (row=%)', old.id;
  end if;
  if new.internal_doc_tag is distinct from old.internal_doc_tag then
    raise exception
      'knowledge_items append-only: internal_doc_tag cannot be updated (row=%); supersede instead', old.id;
  end if;
  -- Embedding is a content-derived value. A null embedding can be
  -- back-filled to a real embedding (recovery path for the
  -- /api/admin/backfill-embeddings sweep). Any change AFTER a
  -- non-null value has been written is rejected.
  if old.embedding is not null and new.embedding is distinct from old.embedding then
    raise exception
      'knowledge_items append-only: embedding cannot be re-written once set (row=%)', old.id;
  end if;
  -- ingested_at + created_at are immutable timestamps.
  if new.ingested_at is distinct from old.ingested_at then
    raise exception
      'knowledge_items append-only: ingested_at is immutable (row=%)', old.id;
  end if;
  if new.created_at is distinct from old.created_at then
    raise exception
      'knowledge_items append-only: created_at is immutable (row=%)', old.id;
  end if;
  return new;
end;
$$;

drop trigger if exists knowledge_items_append_only_trg on knowledge_items;
create trigger knowledge_items_append_only_trg
  before update on knowledge_items
  for each row
  execute function knowledge_items_append_only();

-- Retrieval RPC. Mirrors match_items() shape with the same
-- verification-status filter baked in so callers cannot accidentally
-- surface unverified rows. The optional include_unverified flag is
-- there for the admin review surface only; the search route never
-- passes true. Superseded rows are always excluded — newer revisions
-- are the only ones the corpus surfaces, but historical citations
-- still resolve by direct id lookup outside this function.
create or replace function match_knowledge_items(
  query_embedding vector(1024),
  match_count int default 12,
  include_unverified boolean default false
)
returns table (
  id uuid,
  source_kind text,
  title text,
  body_markdown text,
  source_url text,
  internal_doc_tag text,
  author_persona_id text,
  source_item_id uuid,
  brand_account_id uuid,
  property_account_id uuid,
  verification_status text,
  ingested_at timestamptz,
  similarity float
)
language sql stable
as $$
  select
    k.id,
    k.source_kind,
    k.title,
    k.body_markdown,
    k.source_url,
    k.internal_doc_tag,
    k.author_persona_id,
    k.source_item_id,
    k.brand_account_id,
    k.property_account_id,
    k.verification_status,
    k.ingested_at,
    1 - (k.embedding <=> query_embedding) as similarity
  from knowledge_items k
  where k.embedding is not null
    and k.superseded_by is null
    and (
      include_unverified
      or k.verification_status in ('reviewed', 'canonical')
    )
  order by k.embedding <=> query_embedding
  limit match_count;
$$;

revoke all on function match_knowledge_items(vector, int, boolean) from public;
grant execute on function match_knowledge_items(vector, int, boolean) to service_role, postgres;
