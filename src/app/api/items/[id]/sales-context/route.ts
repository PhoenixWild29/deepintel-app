// GET /api/items/:id/sales-context
// Returns the per-item account chips + recommended owner. Public read
// (the data is non-sensitive), middleware-gated for demo session.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getSalesContext } from "@/lib/sales-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json({ error: "item id must be a UUID" }, { status: 400 });
  }

  try {
    const ctx = await getSalesContext(id);
    return NextResponse.json(ctx);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[sales-context] item ${id}:`, msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
