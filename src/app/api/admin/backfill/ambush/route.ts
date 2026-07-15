// POST /api/admin/backfill/ambush
// Runs the AR-3 detector over the most recent scored items so an admin can
// populate pending Ambush Radar review candidates without waiting for cron.
//
// Body (optional JSON):
//   { limit?: number } // default 200, max 1000

import { NextRequest, NextResponse } from "next/server";
import { detectAmbushSignals } from "@/lib/ambush-detector";
import { getSessionPersona } from "@/lib/auth";
import { getServiceClient } from "@/lib/supabase";
import { isStrategyAdmin } from "@/lib/strategy-roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DEFAULT_ITEM_LIMIT = 200;
const MAX_ITEM_LIMIT = 1_000;

function parseItemLimit(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_ITEM_LIMIT;
  }
  return Math.min(Math.max(Math.floor(value), 1), MAX_ITEM_LIMIT);
}

export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isStrategyAdmin(persona)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const limit = parseItemLimit(body?.limit);

  try {
    const supa = getServiceClient();
    const { data, error } = await supa
      .from("items")
      .select("id")
      .order("published_at", { ascending: false, nullsFirst: false })
      .limit(limit);

    if (error) throw error;

    const itemIds = (data ?? [])
      .map((row) => row.id)
      .filter((id): id is string => typeof id === "string");
    const stats = await detectAmbushSignals(itemIds, supa);

    console.log(
      `[admin/backfill/ambush] correlation_id=${stats.correlation_id} ` +
        `selected=${itemIds.length} scanned=${stats.scanned} ` +
        `candidates=${stats.candidates} llm_invoked=${stats.llm_invoked} ` +
        `inserted=${stats.inserted} skipped_existing=${stats.skipped_existing} ` +
        `errors=${stats.errors}`
    );
    return NextResponse.json(stats);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[admin/backfill/ambush] POST:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
