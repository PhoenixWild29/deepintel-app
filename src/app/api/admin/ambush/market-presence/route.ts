import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { AMBUSH_MARKETS } from "@/lib/ambush-store";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const KEYS = new Set(["category_id", "brand", "market", "intensity", "note"]);
const MARKET_IDS = new Set<string>(AMBUSH_MARKETS.map(({ id }) => id));
type PresenceInput = { category_id: string; brand: string; market: string; intensity: number; note: string };

function text(value: unknown, field: string) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${field} must be a non-empty string`);
  return value.trim();
}
function parsePresence(body: Record<string, unknown>): PresenceInput {
  const unknown = Object.keys(body).find((key) => !KEYS.has(key));
  if (unknown) throw new Error(`${unknown} is not a supported field`);
  const market = text(body.market, "market");
  if (!MARKET_IDS.has(market)) throw new Error("market must be one of the 11 host market ids");
  if (!Number.isInteger(body.intensity) || Number(body.intensity) < 1 || Number(body.intensity) > 5) {
    throw new Error("intensity must be an integer from 1 to 5");
  }
  if (body.note !== undefined && typeof body.note !== "string") throw new Error("note must be a string");
  return { category_id: text(body.category_id, "category_id"), brand: text(body.brand, "brand"),
    market, intensity: Number(body.intensity), note: (body.note as string | undefined)?.trim() ?? "" };
}
export async function GET(req: NextRequest) {
  if (!await getSessionPersona()) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    let query = getServiceClient().from("ambush_market_presence").select("*")
      .order("market", { ascending: true }).order("intensity", { ascending: false });
    const category = req.nextUrl.searchParams.get("category")?.trim();
    if (category) query = query.eq("category_id", category);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ presence: data ?? [] });
  } catch (error: unknown) {
    console.warn("[admin/ambush/market-presence] GET:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to list market presence" }, { status: 500 });
  }
}
export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let input: PresenceInput;
  try { input = parsePresence(await req.json().catch(() => ({}))); }
  catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
  try {
    const db = getServiceClient();
    const lookup = await db.from("ambush_market_presence").select("id, brand")
      .eq("category_id", input.category_id).eq("market", input.market);
    if (lookup.error) throw lookup.error;
    const existing = (lookup.data ?? []).find((row) => row.brand.toLowerCase() === input.brand.toLowerCase());
    const write = existing
      ? db.from("ambush_market_presence").update({ intensity: input.intensity, note: input.note })
          .eq("id", existing.id).select("*").single()
      : db.from("ambush_market_presence").insert(input).select("*").single();
    const { data, error } = await write;
    if (error?.code === "23503") return NextResponse.json(
      { error: "category_id must reference an existing ambush category" }, { status: 400 });
    if (error) throw error;
    try {
      const audit = await db.from("audit_log").insert({ agent_id: "ambush_market_presence_entry",
        tool: "upsert_market_presence", args: { category_id: input.category_id, brand: input.brand,
          market: input.market, intensity: input.intensity }, security_flags: [] });
      if (audit.error) console.warn("[admin/ambush/market-presence] audit:", audit.error.message);
    } catch (auditError: unknown) {
      console.warn("[admin/ambush/market-presence] audit:", auditError instanceof Error ? auditError.message : String(auditError));
    }
    return NextResponse.json({ presence: data }, { status: existing ? 200 : 201 });
  } catch (error: unknown) {
    console.warn("[admin/ambush/market-presence] POST:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to save market presence" }, { status: 500 });
  }
}
