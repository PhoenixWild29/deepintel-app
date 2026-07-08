// GET /api/revenue-engine/warm-paths?account_id=<uuid>
// Read-only warm-path context for the Revenue Engine prospect surface.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin, isStrategyReviewer } from "@/lib/strategy-roles";
import { getWarmPathsForAccount } from "@/lib/warm-paths";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const accountId = req.nextUrl.searchParams.get("account_id") ?? "";
  if (!UUID_RE.test(accountId)) {
    return NextResponse.json(
      { error: "account_id required and must be a UUID" },
      { status: 400 }
    );
  }

  const canIncludePending = isStrategyAdmin(persona) || isStrategyReviewer(persona);
  const includePending = req.nextUrl.searchParams.get("include_pending") === "1";
  if (includePending && !canIncludePending) {
    return NextResponse.json(
      { error: "admin or reviewer role required for pending candidates" },
      { status: 403 }
    );
  }

  try {
    const summary = await getWarmPathsForAccount(accountId, {
      includePending,
      countPending: canIncludePending,
    });
    return NextResponse.json({
      ...summary,
      include_pending: includePending,
      can_include_pending: canIncludePending,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/warm-paths] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
