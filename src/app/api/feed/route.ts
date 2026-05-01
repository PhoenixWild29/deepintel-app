// GET /api/feed?source=&sort=&since=
// Returns the team-wide intel feed.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { SEVERITY_RANK } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const source = searchParams.get("source"); // source_category filter
  const sort = searchParams.get("sort") || "severity";
  const sinceParam = searchParams.get("since");
  const since = sinceParam || new Date(Date.now() - 72 * 3600 * 1000).toISOString();

  const supa = getServiceClient();
  let q = supa.from("items").select("*").gte("published_at", since).limit(200);
  if (source && source !== "all") q = q.eq("source_category", source);

  const { data: items, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const list = items || [];

  if (sort === "severity") {
    list.sort(
      (a: any, b: any) =>
        (SEVERITY_RANK[a.severity as keyof typeof SEVERITY_RANK] ?? 3) -
        (SEVERITY_RANK[b.severity as keyof typeof SEVERITY_RANK] ?? 3)
    );
  } else if (sort === "recent") {
    list.sort((a: any, b: any) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());
  }

  return NextResponse.json({ items: list, total: list.length });
}
