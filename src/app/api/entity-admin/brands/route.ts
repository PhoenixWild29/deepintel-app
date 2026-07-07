// /api/entity-admin/brands — Order 5 BP-3.
//   GET  — list non-deleted brands ordered by canonical_name.
//   POST — create a new canonical Brand row. Admin-only.
//
// All Brand creation goes through this route; the resolver agent
// never creates Brand canonical rows (Spec §3).

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { listBrands, createBrand, type CreateBrandInput } from "@/lib/brand-property-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    const brands = await listBrands();
    return NextResponse.json({ brands });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity-admin/brands] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const canonicalName = typeof body?.canonical_name === "string" ? body.canonical_name.trim() : "";
  if (canonicalName.length === 0) {
    return NextResponse.json({ error: "canonical_name required" }, { status: 400 });
  }
  if (canonicalName.length > NAME_MAX) {
    return NextResponse.json({ error: `canonical_name exceeds ${NAME_MAX} chars` }, { status: 400 });
  }
  const aliases = parseAliases(body?.aliases);
  if (aliases.error) return NextResponse.json({ error: aliases.error }, { status: 400 });
  const input: CreateBrandInput = {
    canonical_name: canonicalName,
    aliases: aliases.aliases,
    parent_brand_id: typeof body?.parent_brand_id === "string" ? body.parent_brand_id : null,
    vertical: typeof body?.vertical === "string" ? body.vertical : null,
    country: typeof body?.country === "string" ? body.country : null,
    region: typeof body?.region === "string" ? body.region : null,
    aor_name: typeof body?.aor_name === "string" ? body.aor_name : null,
    aor_contact: typeof body?.aor_contact === "string" ? body.aor_contact : null,
    public_website: typeof body?.public_website === "string" ? body.public_website : null,
    notes: typeof body?.notes === "string" ? body.notes : null,
    account_id: typeof body?.account_id === "string" ? body.account_id : null,
    created_by_persona_id: persona,
  };
  try {
    const brand = await createBrand(input);
    return NextResponse.json({ brand });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    // Surface DB constraint errors as 400 — these are user-fixable
    // (duplicate canonical_name, bad enum value, etc.).
    const status = /duplicate key|violates|check constraint|already exists/i.test(msg) ? 400 : 500;
    console.warn("[entity-admin/brands] POST:", msg);
    return NextResponse.json({ error: msg }, { status });
  }
}
