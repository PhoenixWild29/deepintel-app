// Vercel Cron endpoint. Triggered hourly per vercel.json.
// Manually triggerable: curl -H "Authorization: Bearer $CRON_SECRET" /api/cron/refresh-sources

import { NextRequest, NextResponse } from "next/server";
import { fetchAllSources } from "@/lib/sources";
import { reasonAndStore } from "@/lib/reasoner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel App Router: maxDuration must be exported from the route file
// (vercel.json `functions.maxDuration` is ignored for app/ routes).
// 300s lets the Reasoner finish 30 Claude calls @ ~2.5s each plus source fetches.
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  return handle(req);
}
export async function POST(req: NextRequest) {
  return handle(req);
}

async function handle(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  // Vercel Cron sets the same header automatically when CRON_SECRET is set.
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  console.log("[cron] refresh-sources start");
  const t0 = Date.now();

  try {
    const raw = await fetchAllSources();
    console.log(`[cron] ${raw.length} raw items from sources in ${Date.now() - t0}ms`);
    const result = await reasonAndStore(raw);
    const dur = Date.now() - t0;
    console.log(`[cron] done in ${dur}ms`, result);
    return NextResponse.json({
      ok: true,
      duration_ms: dur,
      raw_fetched: raw.length,
      ...result,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[cron] failed:", e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
