// The Reasoner — for v0.1 it's a single LLM pass per item.
// Future: split into Planner / Retriever / Reasoner / Reflector / Finalizer / Evaluator.

import { getServiceClient } from "./supabase";
import { scoreItem } from "./claude";
import { embedMany } from "./embeddings";
import type { RawItem } from "@/types";

export interface ReasonResult {
  inserted: number;
  scored: number;
  skipped_existing: number;
  errors: number;
}

/**
 * Take raw items from source agents, score them with Claude, and write to Supabase.
 * - Skips items whose external_id already exists (dedup).
 * - Limits to MAX_PER_RUN to keep cron under maxDuration.
 * - Concurrency-limited to avoid rate-limiting Claude.
 */
export async function reasonAndStore(rawItems: RawItem[]): Promise<ReasonResult> {
  const supa = getServiceClient();
  const result: ReasonResult = { inserted: 0, scored: 0, skipped_existing: 0, errors: 0 };

  // Filter to only new external_ids. Chunk the IN query — Supabase REST URLs
  // have a length cap (PostgREST default ~8KB), and external_ids that include
  // full URLs (e.g. Google News, ~237 chars/each, URL-encoded ~700+ bytes)
  // easily exceed it. A single .in() with too many long values silently
  // returns empty data, defeating dedup and burning Claude calls.
  // Chunk = 20 keeps any single request at ~5KB encoded, well under the cap.
  const externalIds = rawItems.map((i) => i.external_id);
  const existingSet = new Set<string>();
  const DEDUP_BATCH = 20;
  for (let i = 0; i < externalIds.length; i += DEDUP_BATCH) {
    const chunk = externalIds.slice(i, i + DEDUP_BATCH);
    const { data, error } = await supa
      .from("items")
      .select("external_id")
      .in("external_id", chunk);
    if (error) {
      console.warn(`[reasoner] dedup chunk ${i}: ${error.message}`);
      continue;
    }
    for (const row of (data as { external_id: string }[] | null) || []) {
      existingSet.add(row.external_id);
    }
  }
  const newItems = rawItems.filter((i) => !existingSet.has(i.external_id));
  result.skipped_existing = rawItems.length - newItems.length;

  // Cap per-run to control LLM spend.
  const MAX_PER_RUN = 30;
  const toScore = newItems.slice(0, MAX_PER_RUN);

  // Score with limited concurrency (3 concurrent Claude calls).
  const CONCURRENCY = 3;
  type ScoredRow = {
    external_id: string;
    source: string;
    source_name: string;
    url: string;
    headline: string;
    raw_summary: string;
    ai_summary: string;
    ai_actions: Record<string, string>;
    severity: string;
    source_category: string;
    persona_relevance: string[];
    tags: string[];
    published_at: string;
    reasoned_at: string;
    embedding?: number[] | null;
  };
  const scored: ScoredRow[] = [];

  for (let i = 0; i < toScore.length; i += CONCURRENCY) {
    const batch = toScore.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (item) => {
        try {
          const score = await scoreItem(item);
          result.scored++;
          return {
            external_id: item.external_id,
            source: item.source,
            source_name: item.source_name,
            url: item.url,
            headline: item.headline,
            raw_summary: item.raw_summary,
            ai_summary: score.ai_summary,
            ai_actions: score.ai_actions as Record<string, string>,
            severity: score.severity,
            source_category: score.source_category || item.source_category,
            persona_relevance: score.persona_relevance,
            tags: Array.from(new Set([...(item.tags || []), ...(score.tags || [])])),
            published_at: item.published_at,
            reasoned_at: new Date().toISOString(),
          };
        } catch (e: unknown) {
          result.errors++;
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[reasoner] failed to score ${item.external_id}:`, msg);
          return null;
        }
      })
    );
    for (const s of settled) {
      if (s.status === "fulfilled" && s.value) scored.push(s.value);
    }
  }

  if (scored.length === 0) return result;

  // Generate embeddings for the scored items (best-effort — if it fails
  // the items still get inserted with NULL embedding, and a separate
  // /api/admin/backfill-embeddings sweep can fill them in later).
  // One batched OpenAI call for all scored items in this run.
  const embeddingInputs = scored.map((s) => `${s.headline}\n\n${s.ai_summary}`);
  const embeddings = await embedMany(embeddingInputs);
  scored.forEach((s, i) => {
    s.embedding = embeddings[i] ?? null;
  });

  // Bulk upsert with ignoreDuplicates so a single conflicting external_id
  // can't atomically nuke the whole batch (defense in depth — the dedup
  // pre-check above should already have filtered duplicates, but a race
  // between concurrent cron runs could still slip one through).
  const { error } = await supa
    .from("items")
    .upsert(scored, { onConflict: "external_id", ignoreDuplicates: true });
  if (error) {
    console.error("[reasoner] upsert error:", error.message);
    result.errors += scored.length;
  } else {
    result.inserted = scored.length;
  }

  return result;
}
