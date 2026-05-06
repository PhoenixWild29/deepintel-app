// POST /api/search { query }
// Semantic search via pgvector + OpenAI embeddings. Falls back to
// keyword ILIKE if the embedding API call fails (so the box still
// works during an outage).
//
// Auth: middleware-gated. The route assumes a valid demo session.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { embed } from "@/lib/embeddings";
import { generateSynthesis, type SynthInputItem } from "@/lib/synthesis";
import { SEVERITY_RANK, type Item } from "@/types";

interface SemanticItem extends Item {
  similarity?: number;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
      // Fall through to keyword fallback
    } else {
      const items = (data as SemanticItem[]) || [];
      // Synthesis still runs server-side so the analyst-layer Claude pass
      // continues to log usage + telemetry; the UI no longer displays the
      // text, but the field remains in the response for any future surface
      // that wants to render it.
      const synthInputs: SynthInputItem[] = items.map((it) => ({
        severity: it.severity,
        source_category: it.source_category,
        headline: it.headline,
        ai_summary: it.ai_summary,
        similarity: typeof it.similarity === "number" ? it.similarity : null,
      }));
      const synth = await generateSynthesis(query, synthInputs);
      console.log(
        `[synthesis] q="${query.slice(0, 50)}" items=${items.length} ` +
        `tokens_in=${synth.tokensIn} tokens_out=${synth.tokensOut} ` +
        `cache_read=${synth.cacheReadTokens} cache_create=${synth.cacheCreateTokens} ` +
        `duration_ms=${synth.durationMs} fallback=${synth.fallback}`
      );
      return NextResponse.json({
        items,
        total: items.length,
        mode: "semantic",
        synthesis: synth.text,
        synthesis_fallback: synth.fallback,
      });
    }
  }

  // Keyword fallback — used when the embedding call failed (no API key,
  // OpenAI outage, etc.) or the rpc errored. Same shape as before.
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
  return NextResponse.json({ items: list, total: list.length, mode: "keyword" });
}
