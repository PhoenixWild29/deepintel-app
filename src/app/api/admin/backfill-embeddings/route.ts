// POST /api/admin/backfill-embeddings
// Generates embeddings for items that don't have one. Run once after
// the pgvector migration goes live to backfill historical items.
// Auth: same Bearer CRON_SECRET as the cron + cleanup routes.
//
// Curl:
//   curl -X POST https://deepintel-app.vercel.app/api/admin/backfill-embeddings \
//     -H "Authorization: Bearer $CRON_SECRET"
//
// Response: { ok, processed, failed, remaining }
// Stops at MAX_PER_RUN per call to keep within Vercel function limits.
// Re-run until `remaining` is 0.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { embedMany } from "@/lib/embeddings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const BATCH_SIZE = 50; // OpenAI accepts up to 2048 inputs per call but smaller is more responsive
const MAX_PER_RUN = 200; // Cap one invocation; re-run until done

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supa = getServiceClient();

  // Snapshot remaining count first.
  const { count: remainingBefore } = await supa
    .from("items")
    .select("*", { count: "exact", head: true })
    .is("embedding", null);

  const { data: items, error } = await supa
    .from("items")
    .select("id, headline, ai_summary")
    .is("embedding", null)
    .limit(MAX_PER_RUN);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!items || items.length === 0) {
    return NextResponse.json({ ok: true, processed: 0, failed: 0, remaining: 0 });
  }

  let processed = 0;
  let failed = 0;

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    const chunk = items.slice(i, i + BATCH_SIZE);
    const inputs = chunk.map((it) => `${it.headline ?? ""}\n\n${it.ai_summary ?? ""}`);
    const embeddings = await embedMany(inputs);

    for (let j = 0; j < chunk.length; j++) {
      const emb = embeddings[j];
      if (!emb) {
        failed++;
        continue;
      }
      const { error: updateError } = await supa
        .from("items")
        .update({ embedding: emb })
        .eq("id", chunk[j].id);
      if (updateError) {
        console.warn(`[backfill-embeddings] row ${chunk[j].id}: ${updateError.message}`);
        failed++;
      } else {
        processed++;
      }
    }
    console.log(`[backfill-embeddings] progress: ${processed}+${failed}/${items.length}`);
  }

  const remaining = Math.max(0, (remainingBefore ?? 0) - processed);
  return NextResponse.json({ ok: true, processed, failed, remaining });
}
