// POST /api/admin/backfill/people
// One bounded Order 6 P6-6 people / relationship backfill batch.
// Auth: Bearer CRON_SECRET. Historical candidates stay in
// relationship_review_queue for admin approval.

import { NextRequest, NextResponse } from "next/server";
import { backfillPeopleBatch } from "@/lib/people-backfill";
import { requireCronSecret } from "@/lib/request-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;

  const body = await req.json().catch(() => ({}));
  const requestedBatch = Number.isFinite(body?.batch_size)
    ? Math.floor(body.batch_size)
    : undefined;
  const requestedPages = Number.isFinite(body?.max_pages)
    ? Math.floor(body.max_pages)
    : undefined;
  const requestedRecentDays = Number.isFinite(body?.recent_days)
    ? Math.floor(body.recent_days)
    : undefined;

  try {
    const stats = await backfillPeopleBatch({
      batchSize: requestedBatch,
      maxPages: requestedPages,
      recentDays: requestedRecentDays,
    });
    console.log(
      `[admin/backfill/people] correlation_id=${stats.correlation_id} ` +
        `inner_resolver_correlation_id=${stats.inner_resolver_correlation_id ?? "null"} ` +
        `batch_size=${stats.batch_size} max_pages=${stats.max_pages} ` +
        `recent_days=${stats.recent_days} pages_scanned=${stats.pages_scanned} ` +
        `scan_exhausted=${stats.scan_exhausted} scanned=${stats.scanned} ` +
        `queued=${stats.queued} skipped=${stats.skipped} errors=${stats.errors} ` +
        `duration_ms=${stats.duration_ms}`
    );
    return NextResponse.json({ ok: true, ...stats });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[admin/backfill/people] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
