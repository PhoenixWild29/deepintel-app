// Targeted, allowlisted cleanup operations on the items table.
// Auth: same Bearer CRON_SECRET as the cron route.
// Curl:
//   curl -X POST https://deepintel-app.vercel.app/api/admin/cleanup?op=hn-news-noise \
//     -H "Authorization: Bearer $CRON_SECRET"
//
// Each cleanup is a NAMED operation with a hardcoded filter — adding a new
// one requires a code change. This is intentional. We do NOT accept arbitrary
// source/category in the query string; that would be a foot-gun for a route
// that only deletes.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CleanupOp {
  source: string;
  source_category: string;
  description: string;
}

const OPERATIONS: Record<string, CleanupOp> = {
  "hn-news-noise": {
    source: "hackernews",
    source_category: "news",
    description:
      "HackerNews items downgraded to source_category 'news' — accumulated before the points-threshold filter (PR #17) went live. The vast majority were generic AI commentary / Show HN / forum threads, not real competitor signal.",
  },
};

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const op = req.nextUrl.searchParams.get("op");
  if (!op || !OPERATIONS[op]) {
    return NextResponse.json(
      {
        error: "Unknown or missing op query param",
        available_ops: Object.keys(OPERATIONS),
      },
      { status: 400 }
    );
  }

  const { source, source_category, description } = OPERATIONS[op];
  const supa = getServiceClient();

  // Count first so the response can show what got deleted.
  const { count, error: countError } = await supa
    .from("items")
    .select("*", { count: "exact", head: true })
    .eq("source", source)
    .eq("source_category", source_category);

  if (countError) {
    return NextResponse.json({ error: countError.message }, { status: 500 });
  }

  // Sample 3 headlines for the response — verification trail.
  const { data: sample } = await supa
    .from("items")
    .select("headline")
    .eq("source", source)
    .eq("source_category", source_category)
    .limit(3);

  const { error: deleteError } = await supa
    .from("items")
    .delete()
    .eq("source", source)
    .eq("source_category", source_category);

  if (deleteError) {
    console.error("[admin/cleanup] delete error:", deleteError.message);
    return NextResponse.json({ error: deleteError.message }, { status: 500 });
  }

  console.log(`[admin/cleanup] op=${op} deleted=${count ?? 0}`);

  return NextResponse.json({
    ok: true,
    op,
    description,
    deleted_count: count ?? 0,
    sample: (sample || []).map((s) => s.headline as string),
  });
}
