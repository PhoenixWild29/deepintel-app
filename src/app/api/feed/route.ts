// GET /api/feed?source=&sort=&since=
// Returns the team-wide intel feed.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { getSalesContextBulk } from "@/lib/sales-context";
import { getActivationBadgesBulk, getEntityBadgesBulk } from "@/lib/brand-property-store";
import { SEVERITY_RANK, type Item } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const source = searchParams.get("source"); // source_category filter
  const sort = searchParams.get("sort") || "severity";
  const sinceParam = searchParams.get("since");
  let since = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  if (sinceParam) {
    const parsed = Date.parse(sinceParam);
    if (!Number.isFinite(parsed)) {
      return NextResponse.json({ error: "since must be a valid date" }, { status: 400 });
    }
    since = new Date(parsed).toISOString();
  }

  const supa = getServiceClient();
  let q = supa.from("items").select("*").gte("published_at", since).limit(200);
  if (source && source !== "all") q = q.eq("source_category", source);

  const { data: items, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const list: Item[] = (items as Item[] | null) || [];

  if (sort === "severity") {
    list.sort(
      (a, b) =>
        (SEVERITY_RANK[a.severity] ?? 3) -
        (SEVERITY_RANK[b.severity] ?? 3)
    );
  } else if (sort === "recent") {
    list.sort((a, b) => new Date(b.published_at).getTime() - new Date(a.published_at).getTime());
  }

  const itemIds = list.map((i) => i.id);
  const salesContext = await getSalesContextBulk(itemIds, supa);

  // Order 5 BP-4: entity badges for each item (brand / property links
  // via sponsorship.source_item_ids). Best-effort: a failure here logs
  // a warning and returns an empty map; the feed still renders without
  // badges in that case.
  let entityBadges: Record<string, unknown> = {};
  try {
    const badgesMap = await getEntityBadgesBulk(itemIds, supa);
    entityBadges = Object.fromEntries(badgesMap.entries());
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[feed] getEntityBadgesBulk failed:", msg);
  }

  // Run F: mark feed items that produced review-pending or confirmed
  // activation intelligence. Best-effort, like entity badges.
  let activationBadges: Record<string, boolean> = {};
  try {
    const activationSet = await getActivationBadgesBulk(itemIds, supa);
    activationBadges = Object.fromEntries(
      Array.from(activationSet).map((id) => [id, true])
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[feed] getActivationBadgesBulk failed:", msg);
  }

  return NextResponse.json({
    items: list,
    total: list.length,
    sales_context: salesContext,
    entity_badges: entityBadges,
    activation_badges: activationBadges,
  });
}
