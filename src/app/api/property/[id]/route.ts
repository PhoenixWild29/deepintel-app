// GET /api/property/[id] — Order 5 BP-4 public Property detail.
// Mirror of /api/brand/[id]: same auth gating, same 404-on-soft-delete.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getPropertyDetail } from "@/lib/brand-property-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }

  try {
    const detail = await getPropertyDetail(id);
    if (!detail) return NextResponse.json({ error: "Property not found" }, { status: 404 });
    return NextResponse.json(detail);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[property/id] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
