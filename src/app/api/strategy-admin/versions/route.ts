// GET /api/strategy-admin/versions
//
// SD-3: list every strategy_versions row, newest first, with metadata
// only (no rendered_markdown body — see migration 0016's
// list_strategy_versions_summary() function for the SQL projection).
//
// Auth + role: getSessionPersona() -> 401, then
// isStrategyAdmin || isStrategyReviewer -> 403. Both roles need this
// list: admins to see what they've drafted, reviewers to see what's
// awaiting approval.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin, isStrategyReviewer } from "@/lib/strategy-roles";
import { listStrategyVersions } from "@/lib/strategy-versions-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isStrategyAdmin(persona) && !isStrategyReviewer(persona)) {
    return NextResponse.json(
      { error: "admin or reviewer role required" },
      { status: 403 }
    );
  }

  try {
    const versions = await listStrategyVersions();
    return NextResponse.json({ versions });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[strategy_admin_versions] list failed:", msg);
    return NextResponse.json(
      { error: `version list read failed: ${msg}` },
      { status: 500 }
    );
  }
}
