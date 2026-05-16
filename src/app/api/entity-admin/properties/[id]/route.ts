// /api/entity-admin/properties/[id] — Order 5 BP-3.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  updateProperty,
  softDeleteProperty,
  type UpdatePropertyInput,
} from "@/lib/brand-property-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  const patch: UpdatePropertyInput = {};
  for (const key of [
    "canonical_name", "parent_property_id", "property_kind", "sport_category",
    "geography", "public_website", "notes",
  ] as const) {
    if (body?.[key] !== undefined) {
      patch[key] = typeof body[key] === "string" || body[key] === null ? body[key] : undefined;
    }
  }
  if (Array.isArray(body?.aliases)) {
    patch.aliases = body.aliases.filter((x: unknown) => typeof x === "string");
  }
  try {
    const property = await updateProperty(id, patch);
    return NextResponse.json({ property });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = /duplicate key|violates|check constraint|no fields/i.test(msg) ? 400 : 500;
    console.warn("[entity-admin/properties/id] PATCH:", msg);
    return NextResponse.json({ error: msg }, { status });
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }
  try {
    await softDeleteProperty(id);
    return NextResponse.json({ ok: true });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity-admin/properties/id] DELETE:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
