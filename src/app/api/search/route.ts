// POST /api/search { query }
// Semantic search via pgvector + OpenAI embeddings. Falls back to
// keyword ILIKE if the embedding API call fails (so the box still
// works during an outage).
//
// Auth: middleware-gated. The route assumes a valid demo session.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { embed } from "@/lib/embeddings";
import { SEVERITY_RANK, type Item } from "@/types";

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
      return NextResponse.json({
        items: (data as Item[]) || [],
        total: (data || []).length,
        mode: "semantic",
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
