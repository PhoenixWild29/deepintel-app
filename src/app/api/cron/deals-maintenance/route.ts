// Daily cron — drives the deal-maintenance lifecycle. NDJSON streaming
// with the same heartbeat pattern as /api/cron/refresh-sources. Bearer
// CRON_SECRET gate. Vercel cron schedule: "0 9 * * *" (daily 09:00 UTC,
// see vercel.json).

import { NextRequest } from "next/server";
import { runDealMaintenance } from "@/lib/deal-maintenance";
import { finalizeCronRun } from "@/lib/cron-runs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const HEARTBEAT_MS = 10_000;

export async function GET(req: NextRequest) {
  return handle(req);
}
export async function POST(req: NextRequest) {
  return handle(req);
}

function handle(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  const t0 = Date.now();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const writeLine = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      };

      writeLine({ event: "start", at: new Date(t0).toISOString() });

      const ticker = setInterval(() => {
        writeLine({ event: "heartbeat", at_ms: Date.now() - t0 });
      }, HEARTBEAT_MS);

      try {
        console.log("[cron/deals-maintenance] start");
        const result = await runDealMaintenance();
        const dur = Date.now() - t0;
        console.log("[cron/deals-maintenance] done", result);
        try {
          await finalizeCronRun("deals-maintenance", {
            ok: true,
            errors: result.errors,
            sample_error: null,
            summary: { duration_ms: dur, ...result },
            startedAtMs: t0,
          });
        } catch (e: unknown) {
          console.warn("[cron/deals-maintenance] finalizeCronRun threw:", e instanceof Error ? e.message : String(e));
        }
        writeLine({
          event: "complete",
          ok: true,
          duration_ms: dur,
          ...result,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[cron/deals-maintenance] failed:", e);
        try {
          await finalizeCronRun("deals-maintenance", {
            ok: false,
            errors: 1,
            sample_error: msg,
            summary: { error: msg },
            startedAtMs: t0,
          });
        } catch (inner: unknown) {
          console.warn("[cron/deals-maintenance] finalizeCronRun threw:", inner instanceof Error ? inner.message : String(inner));
        }
        writeLine({
          event: "complete",
          ok: false,
          error: msg,
          duration_ms: Date.now() - t0,
        });
      } finally {
        clearInterval(ticker);
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
