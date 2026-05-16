// /api/entity-admin/review-queue — Order 5 BP-3.
//   GET — list pending review-queue rows hydrated with item +
//         candidate canonical info.
//
// Query params:
//   status: "pending" (default) | "all"
//   limit:  1..200 (default 50)

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { listReviewQueue } from "@/lib/brand-property-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const url = new URL(req.url);
  const status = url.searchParams.get("status") === "all" ? "all" : "pending";
  const rawLimit = parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(rawLimit) ? rawLimit : 50;

  try {
    const entries = await listReviewQueue(status, limit);
    return NextResponse.json({ entries });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity-admin/review-queue] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
