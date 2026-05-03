-- pgvector + semantic-search support.
--
-- Adds an embedding column to items, builds an HNSW index for fast
-- cosine-similarity queries, and exposes a stored function the
-- /api/search route calls via supabase.rpc("match_items", ...).
--
-- Embedding model: OpenAI text-embedding-3-large at 1024 dimensions
-- (configured via the API's `dimensions` parameter — keeps us under
-- pgvector's 2000-dim HNSW index limit while staying near-best quality).
-- 1024 also matches Voyage-3's default if we ever swap providers.

-- 1. Enable the extension. Supabase ships pgvector >= 0.6 by default.
create extension if not exists vector;

-- 2. Add the column. Existing items get NULL — backfilled separately
--    via /api/admin/backfill-embeddings.
alter table items add column if not exists embedding vector(1024);

-- 3. HNSW index for fast cosine-similarity. Default params are fine
--    at our scale (low thousands of items); revisit m / ef_construction
--    if recall drops as the table grows.
create index if not exists items_embedding_idx
  on items
  using hnsw (embedding vector_cosine_ops)
  with (m = 16, ef_construction = 64);

-- 4. Search function. Returns matched items ordered by cosine
--    distance (closest first), with similarity score in [0, 1] where
--    1 == identical. The route layer slices to top N.
create or replace function match_items(
  query_embedding vector(1024),
  match_count int default 20
)
returns table (
  id uuid,
  external_id text,
  source text,
  source_category text,
  source_name text,
  url text,
  headline text,
  raw_summary text,
  ai_summary text,
  ai_actions jsonb,
  severity text,
  persona_relevance text[],
  tags text[],
  published_at timestamptz,
  fetched_at timestamptz,
  reasoned_at timestamptz,
  similarity float
)
language sql stable
as $$
  select
    i.id,
    i.external_id,
    i.source,
    i.source_category,
    i.source_name,
    i.url,
    i.headline,
    i.raw_summary,
    i.ai_summary,
    i.ai_actions,
    i.severity,
    i.persona_relevance,
    i.tags,
    i.published_at,
    i.fetched_at,
    i.reasoned_at,
    1 - (i.embedding <=> query_embedding) as similarity
  from items i
  where i.embedding is not null
  order by i.embedding <=> query_embedding
  limit match_count;
$$;
