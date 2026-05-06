// POST /api/search { query }
// Semantic search via pgvector + OpenAI embeddings. Falls back to
// keyword ILIKE if the embedding API call fails (so the box still
// works during an outage).
//
// Auth: middleware-gated. The route assumes a valid demo session.
//
// Ask Curator: when the semantic path returns >=3 items, the
// retrieval set is passed to the Ask Curator agent (Claude Sonnet
// 4.6) which re-ranks for SportsBiz relevance, annotates each kept
// item with a "why this matched" line, drops irrelevant items with a
// reason, and returns a one-line theme. Strict validation; fail-soft
// on any error path returns the embedding-ranked set with a
// curator_status indicating why the curator output is missing.

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { embed } from "@/lib/embeddings";
import { curateSearchResults, type CuratorInputItem } from "@/lib/curator";
import { SEVERITY_RANK, type Item, type PersonaId } from "@/types";

interface SemanticItem extends Item {
  similarity?: number;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function hashQuery(q: string): string {
  return createHash("sha256").update(q).digest("hex").slice(0, 16);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const query = String(body.query || "").trim();
  if (!query) return NextResponse.json({ items: [], total: 0 });

  const queryEmbedding = await embed(query);

  if (queryEmbedding) {
    const supa = getServiceClient();
    const { data, error } = await supa.rpc("match_items", {
      query_embedding: queryEmbedding,
      match_count: 20,
    });
    if (error) {
      console.error("[search] match_items rpc error:", error.message);
      // Fall through to keyword fallback.
    } else {
      const items = (data as SemanticItem[]) || [];
      const curatorInputs: CuratorInputItem[] = items.map((it, i) => ({
        id: it.id,
        rank: i + 1,
        similarity: typeof it.similarity === "number" ? it.similarity : null,
        headline: it.headline,
        ai_summary: it.ai_summary,
        severity: it.severity,
        source_category: it.source_category,
        source_name: it.source_name || null,
        published_at: it.published_at || null,
        tags: Array.isArray(it.tags) ? it.tags : [],
        persona_relevance: (Array.isArray(it.persona_relevance) ? it.persona_relevance : []) as PersonaId[],
      }));
      const run = await curateSearchResults(query, curatorInputs);
      console.log(
        `[ask_curator] q_hash=${hashQuery(query)} items=${items.length} status=${run.status} ` +
        `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
        `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
        `duration_ms=${run.duration_ms}`
      );

      // Audit-log the curator decision (service-role insert; B4a-RLS-compliant).
      // We do NOT store the raw query — only its hash — because future search
      // queries may contain customer-sensitive context.
      //
      // Supabase's insert() resolves with { error } for PostgREST/RLS/schema
      // failures (it doesn't throw), so we explicitly inspect the returned
      // error in addition to wrapping in try/catch for runtime errors. A
      // silent audit-write failure would mask an RLS misconfiguration or
      // schema drift, which defeats the point of the audit trail.
      try {
        const { error: auditError } = await supa.from("audit_log").insert({
          agent_id: "ask_curator",
          tool: "curate_search_results",
          args: {
            query_hash: hashQuery(query),
            mode: "semantic",
            input_item_ids: curatorInputs.map((c) => c.id),
            kept_item_ids: run.curator?.kept.map((k) => k.item_id) ?? [],
            dropped_item_ids: run.curator?.dropped.map((d) => d.item_id) ?? [],
            status: run.status,
            duration_ms: run.duration_ms,
            tokens_in: run.tokens_in,
            tokens_out: run.tokens_out,
            cache_read_tokens: run.cache_read_tokens,
            cache_create_tokens: run.cache_create_tokens,
          },
          security_flags: [],
        });
        if (auditError) {
          console.warn("[ask_curator] audit_log insert returned error:", auditError.message);
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.warn("[ask_curator] audit_log insert threw:", msg);
      }

      return NextResponse.json({
        items,
        total: items.length,
        mode: "semantic",
        curator: run.curator,
        curator_status: run.status,
      });
    }
  }

  // Keyword fallback — used when the embedding call failed (no API key,
  // OpenAI outage, etc.) or the rpc errored. Curator does NOT run on
  // this path; keyword fallback is already a degraded resilience path
  // and an extra Claude call there undermines the cost-control intent.
  const supa = getServiceClient();
  const since = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
  const { data, error } = await supa
    .from("items")
    .select("*")
    .gte("published_at", since)
    .or(`headline.ilike.%${query}%,ai_summary.ilike.%${query}%`)
    .order("published_at", { ascending: false })
    .limit(40);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const list: Item[] = (data as Item[] | null) || [];
  list.sort(
    (a, b) =>
      (SEVERITY_RANK[a.severity] ?? 3) -
      (SEVERITY_RANK[b.severity] ?? 3)
  );
  return NextResponse.json({
    items: list,
    total: list.length,
    mode: "keyword",
    curator: null,
    curator_status: "skipped_keyword",
  });
}
