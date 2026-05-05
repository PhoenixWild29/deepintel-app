// GET /api/items/:id/sales-context
// Returns the per-item account chips + recommended owner. Public read
// (the data is non-sensitive), middleware-gated for demo session.

import { NextRequest, NextResponse } from "next/server";
import { getSalesContext } from "@/lib/sales-context";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "missing item id" }, { status: 400 });

  try {
    const ctx = await getSalesContext(id);
    return NextResponse.json(ctx);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(`[sales-context] item ${id}:`, msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
