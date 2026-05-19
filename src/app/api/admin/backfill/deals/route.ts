// POST /api/admin/backfill/deals
// One-batch BP-6 backfill over existing deals.
// Auth: Bearer CRON_SECRET (same pattern as /api/admin/resolve-accounts).
//
// Body (optional JSON):
//   { batch_size?: number }   // default 25, max 100
//
// curl -X POST $URL/api/admin/backfill/deals \
//   -H "Authorization: Bearer $CRON_SECRET" \
//   -H "Content-Type: application/json" \
//   -d '{"batch_size":25}'
//
// Per Spec_Order_5 §4 "Existing Deals are not migrated automatically.
// Each Deal gets a candidate Sponsorship link in the review queue."
// No LLM in this path — the brand candidate is deterministic via
// deal.account_id → brands.account_id, the property candidate is
// heuristic-only. Admin curation promotes or rejects.
//
// Admin loops the endpoint until `queued: 0` to walk the entire deal
// backlog. Each call is bounded.

import { NextRequest, NextResponse } from "next/server";
import { backfillDealsBatch } from "@/lib/bp6-backfill";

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
    const stats = await backfillDealsBatch(requestedBatch);
    console.log(
      `[admin/backfill/deals] correlation_id=${stats.correlation_id} ` +
        `batch_size=${stats.batch_size} ` +
        `pages_scanned=${stats.pages_scanned} ` +
        `scan_exhausted=${stats.scan_exhausted} ` +
        `fetched=${stats.fetched} ` +
        `queued=${stats.queued} ` +
        `queued_without_brand=${stats.queued_without_brand} ` +
        `skipped_existing_review=${stats.skipped_existing_review} ` +
        `skipped_existing_sponsorship=${stats.skipped_existing_sponsorship} ` +
        `errors=${stats.errors} duration_ms=${stats.duration_ms}`
    );
    return NextResponse.json({ ok: true, ...stats });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[admin/backfill/deals] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
