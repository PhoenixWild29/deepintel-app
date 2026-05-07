// GET /api/revenue-engine/oversight-flags?item_id=<uuid>&status=open|all
//
// SO-2 reader for the "Oversight flags" panel on the Revenue Engine
// page. Returns the up-to-CAP most-recent oversight_flags rows for the
// prospect plus per-severity exact counts under the same status filter
// the rows query uses. Default status filter is "open" — the panel
// only renders open flags per spec §4 ("Resolved flags slide out").
//
// Auth gate + eligibility check mirror the comms-history reader (CH-2):
// 401 unauth, 400 bad item_id / not investment-category, 404 missing.
// Same error-shape contract so the client treats both routes uniformly.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import {
  getProspectFullSignal,
  ProspectIneligibleError,
  ProspectNotFoundError,
} from "@/lib/revenue-engine";
import { getOversightFlagsForProspect } from "@/lib/oversight-flag-store";
import type { OversightFlagStatusFilter } from "@/types";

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

  // Default to "open" — the SO-2 panel shows only open flags. Any
  // value besides "open" or "all" is rejected so a typo doesn't
  // silently fall back to a different slice than the caller expected.
  const rawStatus = req.nextUrl.searchParams.get("status");
  let statusFilter: OversightFlagStatusFilter = "open";
  if (rawStatus !== null) {
    if (rawStatus !== "open" && rawStatus !== "all") {
      return NextResponse.json(
        { error: "status must be 'open' or 'all'" },
        { status: 400 }
      );
    }
    statusFilter = rawStatus;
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
    console.error("[revenue-engine/oversight-flags] eligibility error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  try {
    const summary = await getOversightFlagsForProspect(itemId, { status: statusFilter });
    return NextResponse.json(summary);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/oversight-flags] read error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
