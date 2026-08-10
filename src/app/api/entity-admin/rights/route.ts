import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import {
  EXCLUSIVE_CATEGORIES,
  getRightsAdminSnapshot,
  RIGHTS_TERRITORIES,
  reviewAmbushRightsAssessment,
  savePropertyRight,
  saveRightsHolder,
  setAmbushSignalMarket,
  setSponsorshipExclusivity,
} from "@/lib/rights-admin-store";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import type { ExclusiveCategory, PropertyRightsRole, RightsHolderKind, RightsTerritory } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const HOLDER_KINDS = new Set([
  "governing_association", "league", "tour", "event_organizer",
  "sanctioning_body", "commercial_agent", "federation", "other",
]);
const RIGHTS_ROLES = new Set([
  "governing_association", "event_organizer", "league_operator", "tour_operator",
  "sanctioning_body", "commercial_agent", "co_rights_holder", "unspecified",
]);
const CATEGORIES = new Set<string>(EXCLUSIVE_CATEGORIES);
const TERRITORIES = new Set<string>(RIGHTS_TERRITORIES);

async function requireAdmin() {
  const persona = await getSessionPersona();
  if (!persona) return { persona: null, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isStrategyAdmin(persona)) return { persona: null, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { persona, response: null };
}

function requiredText(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}
function optionalText(value: unknown, field: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new Error(`${field} must be a string or null`);
  return value.trim() || null;
}
function uuid(value: unknown, field: string, optional = false): string | undefined {
  if (optional && (value === undefined || value === null || value === "")) return undefined;
  const parsed = requiredText(value, field);
  if (!UUID_RE.test(parsed)) throw new Error(`${field} must be a UUID`);
  return parsed;
}
function citationUrl(value: unknown): string {
  const parsed = requiredText(value, "source_url");
  let url: URL;
  try { url = new URL(parsed); } catch { throw new Error("source_url must be an HTTP URL"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("source_url must be an HTTP URL");
  return parsed;
}
function timestamp(value: unknown): string | null {
  const parsed = optionalText(value, "source_accessed_at");
  if (parsed && Number.isNaN(Date.parse(parsed))) throw new Error("source_accessed_at must be an ISO timestamp");
  return parsed;
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.response) return auth.response;
  try {
    return NextResponse.json(await getRightsAdminSnapshot());
  } catch (error: unknown) {
    console.warn("[entity-admin/rights] GET:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to load rights curation" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.response || !auth.persona) return auth.response;
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  try {
    const action = requiredText(body.action, "action");
    if (action === "save_rights_holder") {
      const aliases = body.aliases === undefined ? [] : body.aliases;
      if (!Array.isArray(aliases) || aliases.some((value) => typeof value !== "string" || !value.trim())) {
        throw new Error("aliases must be an array of non-empty strings");
      }
      const holderKind = optionalText(body.holder_kind, "holder_kind");
      if (holderKind && !HOLDER_KINDS.has(holderKind)) throw new Error("holder_kind is not supported");
      const holder = await saveRightsHolder({
        id: uuid(body.id, "id", true), canonical_name: requiredText(body.canonical_name, "canonical_name"),
        aliases: aliases.map((value) => String(value).trim()), holder_kind: holderKind as RightsHolderKind | null,
        country: optionalText(body.country, "country"), region: optionalText(body.region, "region"),
        public_website: optionalText(body.public_website, "public_website"),
        notes: optionalText(body.notes, "notes"), account_id: uuid(body.account_id, "account_id", true) ?? null,
      }, auth.persona);
      return NextResponse.json({ rights_holder: holder }, { status: body.id ? 200 : 201 });
    }
    if (action === "save_property_right") {
      const role = requiredText(body.role, "role");
      if (!RIGHTS_ROLES.has(role)) throw new Error("role is not supported");
      if (typeof body.is_primary !== "boolean") throw new Error("is_primary must be a boolean");
      const edge = await savePropertyRight({
        id: uuid(body.id, "id", true), property_id: uuid(body.property_id, "property_id")!,
        rights_holder_id: uuid(body.rights_holder_id, "rights_holder_id")!, role: role as PropertyRightsRole,
        is_primary: body.is_primary, source_url: citationUrl(body.source_url),
        source_label: optionalText(body.source_label, "source_label"),
        source_accessed_at: timestamp(body.source_accessed_at),
      }, auth.persona);
      return NextResponse.json({ property_right: edge }, { status: body.id ? 200 : 201 });
    }
    if (action === "set_sponsorship_exclusivity") {
      if (typeof body.is_category_exclusive !== "boolean") throw new Error("is_category_exclusive must be a boolean");
      const category = optionalText(body.exclusive_category, "exclusive_category");
      const territory = optionalText(body.territory, "territory");
      if (category && !CATEGORIES.has(category)) throw new Error("exclusive_category is not supported");
      if (body.is_category_exclusive && !category) throw new Error("exclusive_category is required for an exclusive sponsorship");
      if (territory && !TERRITORIES.has(territory)) throw new Error("territory is not supported");
      const sponsorship = await setSponsorshipExclusivity({
        sponsorship_id: uuid(body.sponsorship_id, "sponsorship_id")!,
        is_category_exclusive: body.is_category_exclusive, exclusive_category: category as ExclusiveCategory | null,
        territory: territory as RightsTerritory | null, territory_note: optionalText(body.territory_note, "territory_note"),
        exclusivity_source_url: citationUrl(body.source_url),
        exclusivity_source_label: optionalText(body.source_label, "source_label"),
        exclusivity_source_accessed_at: timestamp(body.source_accessed_at),
      }, auth.persona);
      if (!sponsorship) return NextResponse.json({ error: "Sponsorship not found" }, { status: 404 });
      return NextResponse.json({ sponsorship });
    }
    if (action === "set_signal_market") {
      const market = optionalText(body.market, "market");
      if (market && !TERRITORIES.has(market)) throw new Error("market is not supported");
      const result = await setAmbushSignalMarket(uuid(body.signal_id, "signal_id")!, market as RightsTerritory | null, auth.persona);
      if (!result) return NextResponse.json({ error: "Ambush signal not found" }, { status: 404 });
      return NextResponse.json(result);
    }
    if (action === "review_rights_assessment") {
      const allowed = new Set(["action", "assessment_id", "decision"]);
      const unsupported = Object.keys(body).filter((key) => !allowed.has(key));
      if (unsupported.length > 0) {
        throw new Error(`review fields not supported: ${unsupported.join(", ")}`);
      }
      const decision = requiredText(body.decision, "decision");
      if (decision !== "confirm" && decision !== "reject") {
        throw new Error("decision is not supported");
      }
      const reviewed = await reviewAmbushRightsAssessment(
        uuid(body.assessment_id, "assessment_id")!, decision, auth.persona
      );
      if (!reviewed) {
        return NextResponse.json(
          { error: "assessment is not pending or has been superseded" },
          { status: 409 },
        );
      }
      return NextResponse.json({
        ok: true,
        review_status: decision === "confirm" ? "confirmed" : "rejected",
      });
    }
    return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes("must be") || message.includes("not supported") || message.includes("required")) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    console.warn("[entity-admin/rights] POST:", message);
    return NextResponse.json({ error: "Unable to save rights curation" }, { status: 500 });
  }
}
