// Targeted, allowlisted cleanup operations on the items table.
// Auth: same Bearer CRON_SECRET as the cron route.
// Curl:
//   curl -X POST https://deepintel-app.vercel.app/api/admin/cleanup?op=hn-news-noise \
//     -H "Authorization: Bearer $CRON_SECRET"
//
// Each cleanup is a NAMED operation that produces the SET of item IDs to
// delete — adding a new one requires a code change. The route does NOT
// accept arbitrary filter values from the query string; that would be a
// foot-gun for a route that only deletes.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ServiceClient = ReturnType<typeof getServiceClient>;

interface CleanupOp {
  description: string;
  // Each op returns the IDs to delete. Centralizing as "find IDs to delete"
  // lets every op share the same chunked-delete + count + sample code path
  // without each op reimplementing PostgREST URL-length workarounds.
  selectIds: (supa: ServiceClient) => Promise<{ id: string; headline: string }[]>;
}

const OPERATIONS: Record<string, CleanupOp> = {
  "hn-news-noise": {
    description:
      "HackerNews items downgraded to source_category 'news' — accumulated before the points-threshold filter (PR #17) went live. The vast majority were generic AI commentary / Show HN / forum threads, not real competitor signal.",
    selectIds: async (supa) => {
      const { data, error } = await supa
        .from("items")
        .select("id, headline")
        .eq("source", "hackernews")
        .eq("source_category", "news");
      if (error) throw new Error(error.message);
      return (data ?? []).map((r) => ({ id: String(r.id), headline: String(r.headline ?? "") }));
    },
  },
  "rescore-multi-persona": {
    description:
      "Items where persona_relevance has more than one entry. Deletes them so the next cron picks them back up and re-scores with the current prompt — used to clean up multi-persona items scored before PR #20's prompt fix (which were producing only one ai_actions key and naming the persona inline).",
    selectIds: async (supa) => {
      // PostgREST doesn't expose array_length as a filter operator from the
      // JS client, so fetch candidates then filter client-side.
      // Bound by .not(...is null) so we don't drag in items with NULL
      // persona_relevance (orphaned from the v0.1 era).
      const { data, error } = await supa
        .from("items")
        .select("id, headline, persona_relevance")
        .not("persona_relevance", "is", null);
      if (error) throw new Error(error.message);
      return (data ?? [])
        .filter(
          (r) =>
            Array.isArray((r as { persona_relevance?: unknown }).persona_relevance) &&
            ((r as { persona_relevance: unknown[] }).persona_relevance.length > 1)
        )
        .map((r) => ({ id: String(r.id), headline: String(r.headline ?? "") }));
    },
  },
};

// Chunk the delete-by-id IN clause to stay under PostgREST's URL length cap.
// UUIDs are 36 chars; 50 per batch is well under the ~8KB limit even
// URL-encoded (about 2KB worst case).
const DELETE_BATCH = 50;

async function deleteByIds(supa: ServiceClient, ids: string[]): Promise<void> {
  for (let i = 0; i < ids.length; i += DELETE_BATCH) {
    const chunk = ids.slice(i, i + DELETE_BATCH);
    const { error } = await supa.from("items").delete().in("id", chunk);
    if (error) throw new Error(error.message);
  }
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const opName = req.nextUrl.searchParams.get("op");
  if (!opName || !OPERATIONS[opName]) {
    return NextResponse.json(
      {
        error: "Unknown or missing op query param",
        available_ops: Object.keys(OPERATIONS),
      },
      { status: 400 }
    );
  }

  const opSpec = OPERATIONS[opName];
  const supa = getServiceClient();

  let candidates: { id: string; headline: string }[];
  try {
    candidates = await opSpec.selectIds(supa);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[admin/cleanup] op=${opName} select error:`, msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  if (candidates.length === 0) {
    return NextResponse.json({
      ok: true,
      op: opName,
      description: opSpec.description,
      deleted_count: 0,
      sample: [],
    });
  }

  try {
    await deleteByIds(supa, candidates.map((c) => c.id));
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[admin/cleanup] op=${opName} delete error:`, msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  console.log(`[admin/cleanup] op=${opName} deleted=${candidates.length}`);

  return NextResponse.json({
    ok: true,
    op: opName,
    description: opSpec.description,
    deleted_count: candidates.length,
    sample: candidates.slice(0, 3).map((c) => c.headline),
  });
}
