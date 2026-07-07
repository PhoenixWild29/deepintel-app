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
const NAME_MAX = 280;
const ALIAS_MAX = 280;
const ALIASES_MAX = 50;

function parseAliases(value: unknown): { aliases: string[]; error: string | null } {
  if (!Array.isArray(value)) return { aliases: [], error: null };
  if (value.length > ALIASES_MAX) return { aliases: [], error: `aliases max ${ALIASES_MAX}` };
  const aliases: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    const alias = entry.trim();
    if (alias.length > ALIAS_MAX) return { aliases: [], error: `aliases entries max ${ALIAS_MAX} chars` };
    if (alias.length > 0) aliases.push(alias);
  }
  return { aliases, error: null };
}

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
  if (typeof body?.canonical_name === "string" && body.canonical_name.trim().length > NAME_MAX) {
    return NextResponse.json({ error: `canonical_name exceeds ${NAME_MAX} chars` }, { status: 400 });
  }
  for (const key of [
    "canonical_name", "parent_property_id", "property_kind", "sport_category",
    "geography", "public_website", "notes",
  ] as const) {
    if (body?.[key] !== undefined) {
      patch[key] = typeof body[key] === "string" || body[key] === null ? body[key] : undefined;
    }
  }
  if (Array.isArray(body?.aliases)) {
    const aliases = parseAliases(body.aliases);
    if (aliases.error) return NextResponse.json({ error: aliases.error }, { status: 400 });
    patch.aliases = aliases.aliases;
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
