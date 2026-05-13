// Knowledge Base Layer (Order 4) read + write helpers.
//
// The corpus has its own table (knowledge_items, migration 0017) and
// its own pgvector RPC (match_knowledge_items). All three ingestion
// paths land through helpers in this file:
//   - insertKnowledgeItem()  — Path A (PR Newswire mirror) + Path B
//                              (admin ingest). Always writes the row
//                              with verification_status = 'unverified'
//                              by default; admins acknowledge later.
//   - promoteItemToCorpus()  — Path C (item -> corpus). Stamps
//                              source_item_id and gives the admin a
//                              chance to override the title + body.
//   - acknowledgeKnowledgeItem() — flips verification_status, stamps
//                              acknowledged_by + acknowledged_at.
//                              CANONICAL can only be set via this
//                              path per Spec_Order_4 §2.2.
//
// Read paths:
//   - searchKnowledgeItems() — calls match_knowledge_items RPC,
//                              already filters for verified +
//                              non-superseded rows.
//   - getKnowledgeItemById() — citation resolution / detail drawer.
//   - listRecentKnowledgeItems() — admin recent list, includes
//                              unverified so admins can review them.

import { getServiceClient } from "./supabase";
import { embed } from "./embeddings";
import type {
  KnowledgeItem,
  KnowledgeItemMatch,
  KnowledgeSourceKind,
  KnowledgeVerificationStatus,
  PersonaId,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

const FULL_COLUMNS =
  "id, source_kind, title, body_markdown, source_url, internal_doc_tag, author_persona_id, source_item_id, brand_account_id, property_account_id, verification_status, superseded_by, acknowledged_by, acknowledged_at, ingested_at, created_at";

const SUMMARY_COLUMNS =
  "id, source_kind, title, source_url, author_persona_id, source_item_id, verification_status, superseded_by, acknowledged_by, acknowledged_at, ingested_at, created_at";

interface RawKnowledgeRow {
  id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  body_markdown: string;
  source_url: string | null;
  internal_doc_tag: string | null;
  author_persona_id: string | null;
  source_item_id: string | null;
  brand_account_id: string | null;
  property_account_id: string | null;
  verification_status: KnowledgeVerificationStatus;
  superseded_by: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  ingested_at: string;
  created_at: string;
}

function rawToKnowledgeItem(r: RawKnowledgeRow): KnowledgeItem {
  return {
    ...r,
    author_persona_id: r.author_persona_id as PersonaId | null,
    acknowledged_by: r.acknowledged_by as PersonaId | null,
  };
}

export interface InsertKnowledgeItemInput {
  source_kind: KnowledgeSourceKind;
  title: string;
  body_markdown: string;
  source_url?: string | null;
  internal_doc_tag?: string | null;
  author_persona_id?: PersonaId | null;
  source_item_id?: string | null;
  // For Path A only — when source_kind === 'press_release' AND the
  // item is being mirrored from the PR Newswire source agent, we
  // know it is fresh-from-the-wire and pass through the embedding
  // here to avoid a second call into OpenAI. For Path B / Path C
  // omit this and the helper will embed the body itself.
  embedding?: number[] | null;
  // Initial verification_status — defaults to 'unverified'. Path B
  // (admin ingest) typically passes 'reviewed' so admin-curated
  // content surfaces immediately. Spec §2.2 forbids passing
  // 'canonical' through this path — the trigger-level guard isn't
  // strictly enforced (no canonical from non-acknowledge path is a
  // code convention) but the helper rejects it defensively.
  verification_status?: KnowledgeVerificationStatus;
}

/**
 * Insert a single knowledge_items row. Always treats canonical as a
 * forbidden initial state — canonical promotions go through
 * acknowledgeKnowledgeItem() instead. Returns the new row's id.
 */
export async function insertKnowledgeItem(
  input: InsertKnowledgeItemInput,
  supa: ServiceClient = getServiceClient()
): Promise<{ id: string }> {
  if (input.verification_status === "canonical") {
    throw new Error(
      "canonical verification status cannot be set on insert; use acknowledgeKnowledgeItem instead"
    );
  }
  // Embed the body if the caller didn't pass an embedding. Failure
  // is non-fatal — the row lands without an embedding and will be
  // skipped by match_knowledge_items (which requires embedding is
  // not null). An admin backfill job can fill in later.
  let embedding: number[] | null = input.embedding ?? null;
  if (!embedding) {
    const text = `${input.title}\n\n${input.body_markdown}`;
    embedding = await embed(text);
  }
  const { data, error } = await supa
    .from("knowledge_items")
    .insert({
      source_kind: input.source_kind,
      title: input.title,
      body_markdown: input.body_markdown,
      embedding,
      source_url: input.source_url ?? null,
      internal_doc_tag: input.internal_doc_tag ?? null,
      author_persona_id: input.author_persona_id ?? null,
      source_item_id: input.source_item_id ?? null,
      verification_status: input.verification_status ?? "unverified",
    })
    .select("id")
    .maybeSingle();
  if (error) {
    throw new Error(`knowledge_items insert failed: ${error.message}`);
  }
  if (!data) {
    throw new Error("knowledge_items insert returned no row");
  }
  return { id: (data as { id: string }).id };
}

export interface PromoteItemToCorpusInput {
  source_item_id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  body_markdown: string;
  promoter_persona_id: PersonaId;
}

/**
 * Path C — promote an items row to the corpus. Stamps source_item_id
 * so the corpus row keeps a forensic backlink to the original signal.
 * The admin can edit title + body before promoting, so this helper
 * accepts them as inputs rather than re-reading from items.
 *
 * Verification status defaults to 'reviewed' — promotion is an
 * intentional admin action, equivalent to admin ingest, so it
 * shouldn't have to go through a second acknowledge step before
 * appearing in queries. Canonical still requires explicit
 * acknowledge.
 */
export async function promoteItemToCorpus(
  input: PromoteItemToCorpusInput,
  supa: ServiceClient = getServiceClient()
): Promise<{ id: string }> {
  return insertKnowledgeItem(
    {
      source_kind: input.source_kind,
      title: input.title,
      body_markdown: input.body_markdown,
      author_persona_id: input.promoter_persona_id,
      source_item_id: input.source_item_id,
      verification_status: "reviewed",
    },
    supa
  );
}

/**
 * Promote a row to 'canonical' verification status. ONLY this path
 * is allowed to set canonical per Spec_Order_4 §2.2. Stamps the
 * acknowledger + timestamp, which the lifecycle CHECK constraint
 * requires for a canonical row.
 *
 * Codex Order 4 #5: the UPDATE predicate guards both invariants
 * server-side so a stale caller (e.g. a test or future code path
 * that skips the route preflight) still can't canonicalize a
 * superseded row or re-canonicalize an already-canonical row.
 * The route preflight is kept for clean 4xx responses; this is
 * defense in depth.
 */
export async function acknowledgeKnowledgeItem(
  id: string,
  acknowledgerPersonaId: PersonaId,
  supa: ServiceClient = getServiceClient()
): Promise<{ id: string }> {
  const { data, error } = await supa
    .from("knowledge_items")
    .update({
      verification_status: "canonical",
      acknowledged_by: acknowledgerPersonaId,
      acknowledged_at: new Date().toISOString(),
    })
    .eq("id", id)
    .is("superseded_by", null)
    .neq("verification_status", "canonical")
    .select("id")
    .maybeSingle();
  if (error) {
    throw new Error(`knowledge_items acknowledge failed: ${error.message}`);
  }
  if (!data) {
    // No row updated — either the id doesn't exist, the row is
    // superseded, or it's already canonical. The route's pre-flight
    // distinguishes these for the user; here we just surface a
    // generic "not eligible" so the helper stays small.
    throw new Error(
      "knowledge_items acknowledge: row not found, superseded, or already canonical"
    );
  }
  return { id: (data as { id: string }).id };
}

/**
 * Read a single knowledge_items row by id. Used for citation
 * resolution and the detail drawer. Returns null when no row matches.
 */
export async function getKnowledgeItemById(
  id: string,
  supa: ServiceClient = getServiceClient()
): Promise<KnowledgeItem | null> {
  const { data, error } = await supa
    .from("knowledge_items")
    .select(FULL_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`knowledge_items read failed: ${error.message}`);
  }
  if (!data) return null;
  return rawToKnowledgeItem(data as RawKnowledgeRow);
}

/**
 * Bulk-resolve a list of corpus IDs to full rows. Used by the
 * Knowledge Base agent to validate citations and by the route to
 * hydrate the citations block returned to the UI. Returns a Map
 * keyed by id; missing IDs simply do not appear in the map.
 */
export async function getKnowledgeItemsByIds(
  ids: string[],
  supa: ServiceClient = getServiceClient()
): Promise<Map<string, KnowledgeItem>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supa
    .from("knowledge_items")
    .select(FULL_COLUMNS)
    .in("id", ids);
  if (error) {
    throw new Error(`knowledge_items in-list read failed: ${error.message}`);
  }
  const out = new Map<string, KnowledgeItem>();
  for (const row of (data as RawKnowledgeRow[] | null) ?? []) {
    out.set(row.id, rawToKnowledgeItem(row));
  }
  return out;
}

export interface KnowledgeItemSummary {
  id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  source_url: string | null;
  author_persona_id: PersonaId | null;
  source_item_id: string | null;
  verification_status: KnowledgeVerificationStatus;
  superseded_by: string | null;
  acknowledged_by: PersonaId | null;
  acknowledged_at: string | null;
  ingested_at: string;
  created_at: string;
}

interface RawSummary {
  id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  source_url: string | null;
  author_persona_id: string | null;
  source_item_id: string | null;
  verification_status: KnowledgeVerificationStatus;
  superseded_by: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  ingested_at: string;
  created_at: string;
}

/**
 * Recent corpus rows for the admin review surface. Includes
 * unverified rows so admins can promote them. Production user
 * queries go through searchKnowledgeItems instead.
 */
export async function listRecentKnowledgeItems(
  limit: number = 50,
  supa: ServiceClient = getServiceClient()
): Promise<KnowledgeItemSummary[]> {
  const { data, error } = await supa
    .from("knowledge_items")
    .select(SUMMARY_COLUMNS)
    .order("ingested_at", { ascending: false })
    .limit(limit);
  if (error) {
    throw new Error(`knowledge_items list failed: ${error.message}`);
  }
  return ((data as RawSummary[] | null) ?? []).map((r) => ({
    ...r,
    author_persona_id: r.author_persona_id as PersonaId | null,
    acknowledged_by: r.acknowledged_by as PersonaId | null,
  }));
}

/**
 * Semantic retrieval over the corpus. Wraps the match_knowledge_items
 * RPC; the RPC already filters for non-superseded + verified
 * (reviewed/canonical) rows. The route layer never passes
 * include_unverified=true; that flag is plumbed for the admin
 * review surface only.
 */
export async function searchKnowledgeItems(
  queryEmbedding: number[],
  matchCount: number = 12,
  includeUnverified: boolean = false,
  supa: ServiceClient = getServiceClient()
): Promise<KnowledgeItemMatch[]> {
  const { data, error } = await supa.rpc("match_knowledge_items", {
    query_embedding: queryEmbedding,
    match_count: matchCount,
    include_unverified: includeUnverified,
  });
  if (error) {
    throw new Error(`match_knowledge_items rpc failed: ${error.message}`);
  }
  const rows = (data as unknown[] | null) ?? [];
  return rows.map((r) => r as KnowledgeItemMatch);
}

/**
 * Codex Order 4 #2 (round 2 still-open): keyword fallback over the
 * corpus when the OpenAI embedding call is unavailable. Preserves
 * every retrieval invariant the semantic path enforces:
 *   - same table (knowledge_items, NOT items)
 *   - same verification gate (reviewed + canonical only,
 *     never unverified)
 *   - same supersede filter (superseded_by is null)
 * Result rows are returned in the KnowledgeItemMatch shape with
 * similarity null so downstream callers (curator + synthesis) can
 * treat them identically. We do a single ILIKE pass over title +
 * body_markdown rather than a two-stage tsvector setup; the corpus
 * is small enough that simple substring matching is adequate as a
 * degraded path, and there's no separate FTS index to drift.
 */
export async function keywordSearchKnowledgeItems(
  query: string,
  matchCount: number = 12,
  supa: ServiceClient = getServiceClient()
): Promise<KnowledgeItemMatch[]> {
  const trimmed = query.trim();
  if (trimmed.length === 0) return [];
  // Escape ILIKE wildcards so user-supplied % / _ don't behave like
  // wildcards. Supabase's PostgREST .ilike() treats the value as a
  // pattern so we need to escape the LIKE metacharacters that aren't
  // our own % wrapper. \\ also needs escaping for completeness.
  const escaped = trimmed.replace(/[\\%_]/g, (m) => `\\${m}`);
  const pattern = `%${escaped}%`;
  const { data, error } = await supa
    .from("knowledge_items")
    .select(
      "id, source_kind, title, body_markdown, source_url, internal_doc_tag, author_persona_id, source_item_id, brand_account_id, property_account_id, verification_status, ingested_at"
    )
    .is("superseded_by", null)
    .in("verification_status", ["reviewed", "canonical"])
    .or(`title.ilike.${pattern},body_markdown.ilike.${pattern}`)
    .order("ingested_at", { ascending: false })
    .limit(matchCount);
  if (error) {
    throw new Error(`knowledge_items keyword search failed: ${error.message}`);
  }
  const rows = ((data as Omit<KnowledgeItemMatch, "similarity">[] | null) ?? []).map(
    (r) => ({ ...r, similarity: 0 } as KnowledgeItemMatch)
  );
  return rows;
}
