// POST /api/admin/resolve-accounts
// One-shot backfill: resolve accounts + owner recommendations for every
// item from the last `since_days` days (default 30). Auth: same Bearer
// CRON_SECRET as the cron route.
//
// Body (optional JSON):
//   { since_days?: number }   // default 30
//
// curl -X POST $URL/api/admin/resolve-accounts \
//   -H "Authorization: Bearer $CRON_SECRET" \
//   -H "Content-Type: application/json" \
//   -d '{"since_days":30}'

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { resolveAccountsForItems } from "@/lib/account-resolver";
import { recommendOwnersForItems } from "@/lib/owner-recommender";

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
  const sinceDays = Number.isFinite(body?.since_days) && body.since_days > 0
    ? Math.min(365, Math.floor(body.since_days))
    : 30;

  const since = new Date(Date.now() - sinceDays * 86400 * 1000).toISOString();
  const supa = getServiceClient();

  const { data, error } = await supa
    .from("items")
    .select("id")
    .gte("published_at", since)
    .order("published_at", { ascending: false });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const itemIds = ((data as { id: string }[] | null) || []).map((r) => r.id);
  if (itemIds.length === 0) {
    return NextResponse.json({ ok: true, scanned: 0, accounts_linked: 0, owners_recommended: 0 });
  }

  const t0 = Date.now();
  const linkStats = await resolveAccountsForItems(itemIds, supa);
  const ownerStats = await recommendOwnersForItems(itemIds, supa);
  const ms = Date.now() - t0;

  console.log(
    `[admin/resolve-accounts] scanned=${itemIds.length} ` +
    `links=${linkStats.links_inserted} owners=${ownerStats.recommendations_written} ` +
    `errors=${linkStats.errors + ownerStats.errors} duration_ms=${ms}`
  );

  return NextResponse.json({
    ok: true,
    since_days: sinceDays,
    scanned: itemIds.length,
    accounts_linked: linkStats.links_inserted,
    owners_recommended: ownerStats.recommendations_written,
    skipped_no_links: ownerStats.skipped_no_links,
    errors: linkStats.errors + ownerStats.errors,
    duration_ms: ms,
  });
}
