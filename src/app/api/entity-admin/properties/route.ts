// /api/entity-admin/properties — Order 5 BP-3.
//   GET  — list non-deleted properties.
//   POST — create a new canonical Property row.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  listProperties,
  createProperty,
  type CreatePropertyInput,
} from "@/lib/brand-property-store";
import type { PropertyKind } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_KINDS: readonly PropertyKind[] = [
  "league", "team", "venue", "event", "athlete",
  "media_property", "tour", "conference", "league_subproperty",
];
const NAME_MAX = 280;
const ALIAS_MAX = 280;
const ALIASES_MAX = 50;

function parseAliases(value: unknown): { aliases: string[]; error: string | null } {
  if (value === undefined || value === null) return { aliases: [], error: null };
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

export async function GET() {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  try {
    const properties = await listProperties();
    return NextResponse.json({ properties });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity-admin/properties] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const canonicalName = typeof body?.canonical_name === "string" ? body.canonical_name.trim() : "";
  const kind = body?.property_kind;
  if (canonicalName.length === 0) {
    return NextResponse.json({ error: "canonical_name required" }, { status: 400 });
  }
  if (canonicalName.length > NAME_MAX) {
    return NextResponse.json({ error: `canonical_name exceeds ${NAME_MAX} chars` }, { status: 400 });
  }
  if (typeof kind !== "string" || !VALID_KINDS.includes(kind as PropertyKind)) {
    return NextResponse.json(
      { error: `property_kind required; one of ${VALID_KINDS.join(", ")}` },
      { status: 400 }
    );
  }
  const aliases = parseAliases(body?.aliases);
  if (aliases.error) return NextResponse.json({ error: aliases.error }, { status: 400 });
  const input: CreatePropertyInput = {
    canonical_name: canonicalName,
    aliases: aliases.aliases,
    parent_property_id: typeof body?.parent_property_id === "string" ? body.parent_property_id : null,
    property_kind: kind as PropertyKind,
    sport_category: typeof body?.sport_category === "string" ? body.sport_category : null,
    geography: typeof body?.geography === "string" ? body.geography : null,
    public_website: typeof body?.public_website === "string" ? body.public_website : null,
    notes: typeof body?.notes === "string" ? body.notes : null,
    created_by_persona_id: persona,
  };
  try {
    const property = await createProperty(input);
    return NextResponse.json({ property });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    const status = /duplicate key|violates|check constraint/i.test(msg) ? 400 : 500;
    console.warn("[entity-admin/properties] POST:", msg);
    return NextResponse.json({ error: msg }, { status });
  }
}
