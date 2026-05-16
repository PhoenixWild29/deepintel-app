// GET /api/brand/[id] — Order 5 BP-4 public Brand detail.
//
// Auth-gated by middleware (any signed-in persona). Not admin-gated;
// detail views are read-only and visible to anyone who can use the
// app. Soft-deleted brands return 404.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getBrandDetail } from "@/lib/brand-property-store";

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
    const detail = await getBrandDetail(id);
    if (!detail) return NextResponse.json({ error: "Brand not found" }, { status: 404 });
    return NextResponse.json(detail);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[brand/id] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
