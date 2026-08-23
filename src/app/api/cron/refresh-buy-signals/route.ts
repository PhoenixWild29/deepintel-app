import { NextRequest, NextResponse } from "next/server";
import { runBuySignals } from "@/lib/buy-signals";
import { finalizeCronRun } from "@/lib/cron-runs";
import { requireCronSecret } from "@/lib/request-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 150;

export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}

async function handle(request: NextRequest) {
  const unauthorized = requireCronSecret(request);
  if (unauthorized) return unauthorized;

  const startedAt = Date.now();
  try {
    const result = await runBuySignals({ persist: true });
    const ok = result.errors === 0;
    await finalizeCronRun("refresh-buy-signals", {
      ok,
      errors: result.errors,
      sample_error: result.sample_error ?? null,
      summary: {
        duration_ms: result.duration_ms,
        fetched: result.fetched,
        detected: result.detected,
        selected: result.selected,
        inserted: result.inserted,
        skipped_existing: result.skipped_existing,
        query_yields: result.query_yields,
        organization_resolution: result.organization_resolution,
      },
      startedAtMs: startedAt,
    });
    return NextResponse.json({
      ok,
      duration_ms: result.duration_ms,
      fetched: result.fetched,
      detected: result.detected,
      selected: result.selected,
      inserted: result.inserted,
      skipped_existing: result.skipped_existing,
      errors: result.errors,
      query_yields: result.query_yields,
      organization_resolution: result.organization_resolution,
      ...(result.sample_error ? { sample_error: result.sample_error } : {}),
    }, { status: ok ? 200 : 500 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    await finalizeCronRun("refresh-buy-signals", {
      ok: false,
      errors: 1,
      sample_error: message,
      summary: { error: message.slice(0, 300) },
      startedAtMs: startedAt,
    });
    return NextResponse.json({ error: "Buy-signals refresh failed" }, { status: 500 });
  }
}
