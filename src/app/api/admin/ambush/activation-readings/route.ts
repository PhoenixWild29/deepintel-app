import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KEYS = new Set([
  "category_id", "headline", "assets", "landing", "quality",
  "integration_score", "placement_count", "reading_date", "note",
]);
const QUALITIES = new Set(["strong", "diluted", "at_risk"]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type ActivationInput = {
  category_id: string; headline: string; assets: string; landing: string;
  quality: "strong" | "diluted" | "at_risk"; integration_score: number | null;
  placement_count: number | null; reading_date: string; note: string;
};

function requiredText(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}

function optionalText(value: unknown, field: string) {
  if (value !== undefined && typeof value !== "string") throw new Error(`${field} must be a string`);
  return (value as string | undefined)?.trim() ?? "";
}

function nullableInteger(value: unknown, field: string, max?: number) {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || Number(value) < 0 || (max !== undefined && Number(value) > max)) {
    throw new Error(`${field} must be null or an integer from 0${max === undefined ? "" : ` to ${max}`}`);
  }
  return Number(value);
}

function parseReading(body: Record<string, unknown>): ActivationInput {
  const unsupported = Object.keys(body).find((key) => !KEYS.has(key));
  if (unsupported) throw new Error(`${unsupported} is not a supported field`);
  if (typeof body.quality !== "string" || !QUALITIES.has(body.quality)) {
    throw new Error("quality must be strong, diluted, or at_risk");
  }
  const readingDate = requiredText(body.reading_date, "reading_date");
  const parsedDate = new Date(`${readingDate}T00:00:00Z`);
  if (!DATE_RE.test(readingDate) || Number.isNaN(parsedDate.getTime())
      || parsedDate.toISOString().slice(0, 10) !== readingDate) {
    throw new Error("reading_date must be a valid YYYY-MM-DD date");
  }
  return {
    category_id: requiredText(body.category_id, "category_id"),
    headline: optionalText(body.headline, "headline"),
    assets: optionalText(body.assets, "assets"),
    landing: optionalText(body.landing, "landing"),
    quality: body.quality as ActivationInput["quality"],
    integration_score: nullableInteger(body.integration_score, "integration_score", 100),
    placement_count: nullableInteger(body.placement_count, "placement_count"),
    reading_date: readingDate,
    note: optionalText(body.note, "note"),
  };
}

export async function GET(req: NextRequest) {
  if (!await getSessionPersona()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    let query = getServiceClient().from("activation_readings").select("*")
      .order("reading_date", { ascending: false })
      .order("created_at", { ascending: false }).limit(100);
    const category = req.nextUrl.searchParams.get("category")?.trim();
    if (category) query = query.eq("category_id", category);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ readings: data ?? [] });
  } catch (error: unknown) {
    console.warn("[admin/ambush/activation-readings] GET:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to list activation readings" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let input: ActivationInput;
  try { input = parseReading((await req.json().catch(() => ({}))) as Record<string, unknown>); }
  catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
  try {
    const db = getServiceClient();
    const { data, error } = await db.from("activation_readings")
      .insert({ ...input, created_by: persona }).select("*").single();
    if (error?.code === "23503") return NextResponse.json(
      { error: "category_id must reference an existing ambush category" }, { status: 400 });
    if (error) throw error;
    try {
      const audit = await db.from("audit_log").insert({
        agent_id: "activation_reading_entry", tool: "create_activation_reading",
        args: { category_id: input.category_id, quality: input.quality,
          integration_score: input.integration_score, reading_date: input.reading_date },
        security_flags: [],
      });
      if (audit.error) console.warn("[admin/ambush/activation-readings] audit:", audit.error.message);
    } catch (auditError: unknown) {
      console.warn("[admin/ambush/activation-readings] audit:", auditError instanceof Error ? auditError.message : String(auditError));
    }
    return NextResponse.json({ reading: data }, { status: 201 });
  } catch (error: unknown) {
    console.warn("[admin/ambush/activation-readings] POST:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to create activation reading" }, { status: 500 });
  }
}
