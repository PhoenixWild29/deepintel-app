// /api/people-admin/people - Order 6 P6-3.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const url = new URL(req.url);
  const rawLimit = parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT, MAX_LIMIT));
  const search = (url.searchParams.get("search") ?? "").trim().slice(0, 100);

  try {
    const supa = getServiceClient();
    let query = supa
      .from("account_people")
      .select("*, account:accounts!account_id(canonical_name)")
      .eq("is_deleted", false)
      .eq("profile_status", "canonical")
      .order("full_name", { ascending: true })
      .limit(limit);
    if (search) {
      query = query.ilike("full_name", `%${search.replace(/[%_]/g, "")}%`);
    }
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return NextResponse.json({ people: data ?? [] });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[people-admin/people] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
