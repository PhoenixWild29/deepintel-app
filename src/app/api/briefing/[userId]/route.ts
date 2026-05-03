// GET /api/briefing/:userId/today
// Returns the personalized briefing for one persona for the current day.

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getServiceClient } from "@/lib/supabase";
import { SEVERITY_RANK, type Item } from "@/types";
import { SESSION_COOKIE, isDemoUserId } from "@/lib/auth-demo";

type ScoredItem = Item & { _score: number };

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId: urlUserId } = await params;
  // Demo gate: trust the session cookie, not the URL. The route still
  // takes a [userId] segment for legacy compatibility but the only
  // briefing the caller can ever see is their own.
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE)?.value;
  if (!session || !isDemoUserId(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (urlUserId !== session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const userId = session;
  const supa = getServiceClient();

  // Look up the profile for source-weight scoring.
  const { data: profile } = await supa
    .from("profiles")
    .select("*")
    .eq("user_id", userId)
    .single();

  if (!profile) {
    return NextResponse.json({ error: "profile not found" }, { status: 404 });
  }

  // Pull last 72 hours of items relevant to this persona.
  const since = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  const { data: items, error } = await supa
    .from("items")
    .select("*")
    .gte("published_at", since)
    .contains("persona_relevance", [userId])
    .order("published_at", { ascending: false })
    .limit(80);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const weighted: ScoredItem[] = ((items as Item[] | null) || []).map((it) => {
    const w = (profile.source_weights || {})[it.source_category] ?? 0.5;
    const sevScore = 4 - (SEVERITY_RANK[it.severity] ?? 3);
    return { ...it, _score: sevScore * w };
  });

  weighted.sort((a, b) => b._score - a._score);

  const top_three = weighted.slice(0, 3);
  const top3Ids = new Set(top_three.map((i) => i.id));

  // Section the rest by source_category.
  const sections: Record<string, ScoredItem[]> = {};
  weighted
    .filter((i) => !top3Ids.has(i.id))
    .forEach((i) => {
      const key = i.source_category;
      if (!sections[key]) sections[key] = [];
      sections[key].push(i);
    });

  return NextResponse.json({
    user: { id: profile.user_id, name: profile.name, role: profile.role },
    generated_at: new Date().toISOString(),
    top_three,
    sections,
    total_items: weighted.length,
  });
}
