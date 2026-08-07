// Vercel Cron endpoint. Triggered every 4 hours per vercel.json (0 */4 * * *).
// Manually triggerable: curl -H "Authorization: Bearer $CRON_SECRET" /api/cron/refresh-sources
//
// Response is NDJSON streaming (one JSON object per line):
//   {"event":"start", ...}
//   {"event":"heartbeat","at_ms":N}
//   ... (one heartbeat every ~10s while work runs)
//   {"event":"complete","ok":true, ...summary fields...}
//
// On a partial failure (some/all items fail to score or upsert), the summary
// includes errors>0 and a `sample_error` string — the first error message seen
// that run — so outages like Anthropic credit exhaustion are diagnosable from
// the response alone, without opening Vercel logs.
//
// Streaming is required because the work runs ~60-90 seconds, and
// Vercel's edge proxy enforces a ~60s "response-start" timeout
// independent of maxDuration. Without periodic output the edge tears
// the connection down before the function finishes.

import { NextRequest } from "next/server";
import { fetchAllSources } from "@/lib/sources";
import { reasonAndStore } from "@/lib/reasoner";
import { finalizeCronRun } from "@/lib/cron-runs";
import { requireCronSecret } from "@/lib/request-auth";
import { generateSalesIntelDigest } from "@/lib/sales-intel-digest";
import { deliverDigestEmail } from "@/lib/digest-email";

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
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;

  const t0 = Date.now();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const writeLine = (obj: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
      };

      writeLine({ event: "start", at: new Date(t0).toISOString() });

      // Heartbeat ticker — keeps the edge connection alive while work runs.
      const ticker = setInterval(() => {
        writeLine({ event: "heartbeat", at_ms: Date.now() - t0 });
      }, HEARTBEAT_MS);

      try {
        console.log("[cron] refresh-sources start");
        const { items: raw, source_counts } = await fetchAllSources();
        const fetchMs = Date.now() - t0;
        console.log(`[cron] ${raw.length} raw items from sources in ${fetchMs}ms`);
        writeLine({ event: "fetched", at_ms: fetchMs, raw_fetched: raw.length, source_counts });

        const result = await reasonAndStore(raw);
        let digest: Record<string, unknown>;
        try {
          const generated = await generateSalesIntelDigest("scheduled");
          let delivery: Record<string, unknown> = { status: "not_attempted_existing_digest" };
          if (!generated.reused) {
            try {
              delivery = await deliverDigestEmail(generated);
            } catch {
              console.warn("[cron] digest delivery threw unexpectedly");
              delivery = { status: "failed", error: "unexpected_delivery_error" };
            }
          }
          digest = {
            status: generated.reused ? "already_generated" : "generated",
            id: generated.id,
            file_name: generated.fileName,
            section_counts: generated.sectionCounts,
            delivery,
          };
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn("[cron] digest generation failed:", message);
          digest = { status: "failed", error: message };
        }
        const dur = Date.now() - t0;
        console.log(`[cron] done in ${dur}ms`, result);

        // Persist the run + alert on errors. finalizeCronRun never throws,
        // but guard anyway so it can't tear down the stream.
        try {
          await finalizeCronRun("refresh-sources", {
            ok: true,
            errors: result.errors,
            sample_error: result.sample_error ?? null,
            failure_reason: result.failure_reason ?? null,
            summary: { duration_ms: dur, raw_fetched: raw.length, source_counts, digest, ...result },
            startedAtMs: t0,
          });
        } catch (e: unknown) {
          console.warn("[cron] finalizeCronRun threw:", e instanceof Error ? e.message : String(e));
        }

        writeLine({
          event: "complete",
          ok: true,
          duration_ms: dur,
          raw_fetched: raw.length,
          source_counts,
          digest,
          ...result,
        });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[cron] failed:", e);
        try {
          await finalizeCronRun("refresh-sources", {
            ok: false,
            errors: 1,
            sample_error: msg,
            summary: { error: msg },
            startedAtMs: t0,
          });
        } catch (inner: unknown) {
          console.warn("[cron] finalizeCronRun threw:", inner instanceof Error ? inner.message : String(inner));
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
