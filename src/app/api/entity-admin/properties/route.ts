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
  if (typeof kind !== "string" || !VALID_KINDS.includes(kind as PropertyKind)) {
    return NextResponse.json(
      { error: `property_kind required; one of ${VALID_KINDS.join(", ")}` },
      { status: 400 }
    );
  }
  const input: CreatePropertyInput = {
    canonical_name: canonicalName,
    aliases: Array.isArray(body?.aliases) ? body.aliases.filter((x: unknown) => typeof x === "string") : [],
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
