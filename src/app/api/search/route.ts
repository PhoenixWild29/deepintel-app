// POST /api/search { user_id, query }
// v0.1: simple keyword + recency search across stored items. v0.2: semantic via pgvector.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const query = String(body.query || "").trim();
  if (!query) return NextResponse.json({ items: [] });

  const supa = getServiceClient();
  const since = new Date(Date.now() - 14 * 86400 * 1000).toISOString();

  // Use Postgres ilike across headline + ai_summary + tags.
  const { data, error } = await supa
    .from("items")
    .select("*")
    .gte("published_at", since)
    .or(`headline.ilike.%${query}%,ai_summary.ilike.%${query}%`)
    .order("published_at", { ascending: false })
    .limit(40);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ items: data || [], total: (data || []).length });
}
