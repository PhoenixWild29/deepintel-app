// GET /api/strategy-admin/versions/[id]
//
// SD-3: full strategy_versions row including rendered_markdown. Used
// by the version-detail modal and by the diff view (which fetches two
// rows by id and runs jsdiff client-side).
//
// Auth + role mirrors the list route: admin OR reviewer.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin, isStrategyReviewer } from "@/lib/strategy-roles";
import { getStrategyVersionById } from "@/lib/strategy-versions-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
) {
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

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(
      { error: "id must be a uuid" },
      { status: 400 }
    );
  }

  try {
    const version = await getStrategyVersionById(id);
    if (!version) {
      return NextResponse.json(
        { error: "version not found" },
        { status: 404 }
      );
    }
    return NextResponse.json({ version });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[strategy_admin_version_detail] id=${id} read failed:`,
      msg
    );
    return NextResponse.json(
      { error: `version read failed: ${msg}` },
      { status: 500 }
    );
  }
}
