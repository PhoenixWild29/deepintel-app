// GET /api/health — cron freshness for external uptime monitors.
//
// Public (no session): minimal per-job status so a monitor can poll it.
// Returns 200 only when EVERY job is healthy; 503 when any job is
// unhealthy or unknown — so a monitor pointed here catches both a
// failing cron AND a total cron outage (cron never fires → rows go
// stale → unhealthy).
//
// Detail fields (errors, sample_error, summary) are exposed ONLY when a
// valid `Authorization: Bearer <CRON_SECRET>` is presented AND
// CRON_SECRET is non-empty — they can carry raw provider error text.

import { NextRequest, NextResponse } from "next/server";
import { getCronHealth } from "@/lib/cron-runs";
import { getGoogleNewsRssHealth } from "@/lib/sources/google-news-access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FAILURE_REASON_TEXT = {
  anthropic_quota: "Anthropic API quota exhausted or credits depleted, check the Anthropic console",
  anthropic_auth: "Anthropic API authentication failed, check the Anthropic API key and Anthropic console",
  unknown: "Unknown failure, inspect the authenticated health details",
} as const;

export async function GET(req: NextRequest) {
  const health = await getCronHealth();
  const allHealthy = health.jobs.length > 0 && health.jobs.every((j) => j.status === "healthy");

  const secret = process.env.CRON_SECRET;
  const detailed = !!secret && req.headers.get("authorization") === `Bearer ${secret}`;

  const jobs = health.jobs.map((j) => {
    const base = {
      job: j.job,
      status: j.status,
      healthy: j.status === "healthy",
      last_run_at: j.last_run_at,
      last_success_at: j.last_success_at,
      minutes_since_success: j.minutes_since_success,
      last_ok: j.last_ok,
      ...(j.status === "unhealthy" && j.failure_reason
        ? { failure_reason: FAILURE_REASON_TEXT[j.failure_reason] }
        : {}),
    };
    return detailed
      ? { ...base, errors: j.errors, sample_error: j.sample_error, summary: j.summary }
      : base;
  });

  return NextResponse.json(
    {
      ok: allHealthy,
      checked_at: new Date().toISOString(),
      jobs,
      sources: { google_news_rss: getGoogleNewsRssHealth() },
    },
    { status: allHealthy ? 200 : 503 }
  );
}
