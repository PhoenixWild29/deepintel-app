// GET /api/revenue-engine/comms-history?item_id=<uuid>
//
// CH-2 reader for the "Previous outreach to this prospect" panel on
// the Revenue Engine page. Returns the up-to-CAP most recent
// comms_history rows for the prospect, plus the true DB count so the
// UI can render "Showing most recent N of M" when the cap engages.
//
// Auth gate + eligibility check mirror the RE-2 implementation route:
// 401 unauth, 400 bad item_id / not investment-category, 404 missing.
// Same error-shape contract so the client can treat both routes
// uniformly.
//
// Join-key resolution lives in getCommsHistoryForProspect() — this
// route is a thin auth + validation wrapper.
import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import {
  getProspectFullSignal,
  ProspectIneligibleError,
  ProspectNotFoundError,
} from "@/lib/revenue-engine";
import { getCommsHistoryForProspect } from "@/lib/comms-history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const itemId = req.nextUrl.searchParams.get("item_id") ?? "";
  if (!itemId || !UUID_RE.test(itemId)) {
    return NextResponse.json(
      { error: "item_id required and must be a UUID" },
      { status: 400 }
    );
  }

  try {
    await getProspectFullSignal(itemId);
  } catch (e: unknown) {
    if (e instanceof ProspectNotFoundError) {
      return NextResponse.json({ error: e.message }, { status: 404 });
    }
    if (e instanceof ProspectIneligibleError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/comms-history] eligibility error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  try {
    const summary = await getCommsHistoryForProspect(itemId);
    return NextResponse.json(summary);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/comms-history] read error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
