// GET /api/revenue-engine/prospects
// Returns up to 5 real prospect candidates from the investment-signal
// stream. Auth-gated by B4b session. Read-only.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getProspectCandidates } from "@/lib/revenue-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const prospects = await getProspectCandidates();
    return NextResponse.json({ prospects });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/prospects] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
