// GET /api/revenue-engine/prospects
// Returns read-only prospect lanes for investment signals, target-universe
// accounts, the future hot-lead hook, and reviewed venue opportunities.
// Auth-gated by B4b session.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getProspectLanes } from "@/lib/prospect-lanes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const lanes = await getProspectLanes();
    return NextResponse.json({ prospects: lanes.investment, lanes });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/prospects] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
