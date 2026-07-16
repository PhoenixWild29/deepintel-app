import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS = new Set(["image", "video", "page", "other"]);
const ATTACH_KEYS = new Set(["kind", "url", "caption", "source_channel", "verified"]);
type Asset = { kind: string; url: string; caption: string; source_channel: string; verified: boolean; captured_at: string };
function httpUrl(value: unknown): string {
  if (typeof value !== "string") throw new Error("url must be an http/https URL");
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error();
    return parsed.toString();
  } catch {
    throw new Error("url must be an http/https URL");
  }
}
function text(value: unknown, field: string): string {
  if (value === undefined) return "";
  if (typeof value !== "string") throw new Error(`${field} must be a string`);
  if (value.length > 500) throw new Error(`${field} must be 500 characters or fewer`);
  return value;
}
function parseAsset(body: Record<string, unknown>): Omit<Asset, "captured_at"> {
  if (Object.keys(body).some((key) => !ATTACH_KEYS.has(key))) throw new Error("body contains unsupported fields");
  if (typeof body.kind !== "string" || !KINDS.has(body.kind)) throw new Error("kind must be image, video, page, or other");
  if (body.verified !== undefined && typeof body.verified !== "boolean") throw new Error("verified must be a boolean");
  return { kind: body.kind, url: httpUrl(body.url), caption: text(body.caption, "caption"), source_channel: text(body.source_channel, "source_channel"), verified: body.verified ?? false };
}
async function authorize(): Promise<{ persona: string } | { response: NextResponse }> {
  const persona = await getSessionPersona();
  if (!persona) return { response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isStrategyAdmin(persona)) return { response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { persona };
}
async function signalExists(supa: ReturnType<typeof getServiceClient>, id: string) {
  const { data, error } = await supa.from("ambush_signals").select("id").eq("id", id).maybeSingle();
  if (error) throw error;
  return Boolean(data);
}
async function audit(supa: ReturnType<typeof getServiceClient>, persona: string, args: Record<string, unknown>) {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "ambush_asset_curation",
      tool: "curate_ambush_signal_asset",
      args: { reviewer_persona_id: persona, ...args },
      security_flags: [],
    });
    if (error) console.warn("[admin/ambush/signals/id/assets] audit:", error.message);
  } catch (error: unknown) {
    console.warn("[admin/ambush/signals/id/assets] audit:", error instanceof Error ? error.message : String(error));
  }
}
function invalidId(id: string) {
  return UUID_RE.test(id) ? null : NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const idError = invalidId(id);
  if (idError) return idError;
  let input: Omit<Asset, "captured_at">;
  try {
    input = parseAsset((await req.json().catch(() => ({}))) as Record<string, unknown>);
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
  try {
    const supa = getServiceClient();
    if (!(await signalExists(supa, id))) return NextResponse.json({ error: "ambush signal not found" }, { status: 404 });
    const asset: Asset = { ...input, captured_at: new Date().toISOString() };
    const { error } = await supa.from("ambush_signal_assets").insert({ signal_id: id, ...asset });
    const duplicate = error?.code === "23505";
    if (error && !duplicate) throw error;
    let responseAsset = asset;
    if (duplicate) {
      const existing = await supa
        .from("ambush_signal_assets")
        .select("kind, url, caption, source_channel, verified, captured_at")
        .eq("signal_id", id)
        .eq("url", input.url)
        .maybeSingle();
      if (existing.error) throw existing.error;
      if (!existing.data) throw new Error("duplicate asset could not be loaded");
      responseAsset = existing.data as Asset;
    }
    await audit(supa, auth.persona, { signal_id: id, action: "attach", url: input.url, duplicate });
    return NextResponse.json({ ok: true, ...(duplicate ? { duplicate: true } : {}), asset: responseAsset });
  } catch (error: unknown) {
    console.warn("[admin/ambush/signals/id/assets] POST:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to attach asset" }, { status: 500 });
  }
}
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await authorize();
  if ("response" in auth) return auth.response;
  const { id } = await params;
  const idError = invalidId(id);
  if (idError) return idError;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  let url: string;
  try {
    if (Object.keys(body).some((key) => key !== "url")) throw new Error("body contains unsupported fields");
    url = httpUrl(body.url);
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }
  try {
    const supa = getServiceClient();
    if (!(await signalExists(supa, id))) return NextResponse.json({ error: "ambush signal not found" }, { status: 404 });
    const { count, error } = await supa
      .from("ambush_signal_assets")
      .delete({ count: "exact" })
      .eq("signal_id", id)
      .eq("url", url);
    if (error) throw error;
    const deleted = count ?? 0;
    await audit(supa, auth.persona, { signal_id: id, action: "delete", url, deleted });
    return NextResponse.json({ ok: true, deleted });
  } catch (error: unknown) {
    console.warn("[admin/ambush/signals/id/assets] DELETE:", error instanceof Error ? error.message : String(error));
    return NextResponse.json({ error: "Unable to delete asset" }, { status: 500 });
  }
}
