// POST /api/admin/backfill/items
// One-batch BP-6 backfill over historical items.
// Auth: Bearer CRON_SECRET (same pattern as /api/admin/resolve-accounts).
//
// Body (optional JSON):
//   { batch_size?: number }   // default 10, max 25
//
// curl -X POST $URL/api/admin/backfill/items \
//   -H "Authorization: Bearer $CRON_SECRET" \
//   -H "Content-Type: application/json" \
//   -d '{"batch_size":10}'
//
// Admin loops this endpoint until `scanned: 0` to walk through the
// entire backlog. Each call is bounded to keep response start under
// the Vercel edge ~60s threshold.

import { NextRequest, NextResponse } from "next/server";
import { backfillItemsBatch } from "@/lib/bp6-backfill";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const requestedBatch = Number.isFinite(body?.batch_size) ? Math.floor(body.batch_size) : undefined;

  try {
    const stats = await backfillItemsBatch(requestedBatch);
    console.log(
      `[admin/backfill/items] correlation_id=${stats.correlation_id} ` +
        `inner_resolver_correlation_id=${stats.inner_resolver_correlation_id ?? "null"} ` +
        `batch_size=${stats.batch_size} ` +
        `pages_scanned=${stats.pages_scanned} ` +
        `scan_exhausted=${stats.scan_exhausted} ` +
        `fetched=${stats.fetched} ` +
        `scanned=${stats.scanned} auto_linked=${stats.auto_linked} ` +
        `queued_pending=${stats.queued_pending} ` +
        `llm_invoked=${stats.llm_invoked} ` +
        `not_sponsorship_event=${stats.not_sponsorship_event} ` +
        `skipped_category=${stats.skipped_category} ` +
        `skipped_existing_review=${stats.skipped_existing_review} ` +
        `errors=${stats.errors} duration_ms=${stats.duration_ms}`
    );
    return NextResponse.json({ ok: true, ...stats });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[admin/backfill/items] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
