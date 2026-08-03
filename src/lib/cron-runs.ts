// Operational cron run-log + health + alerting.
//
// BEST-EFFORT THROUGHOUT: nothing exported here may throw into a cron's
// NDJSON stream, and everything tolerates the cron_runs table not
// existing yet (so deploying this code before migration 0023 is run
// cannot break the crons). On any trouble we log a warning and degrade
// to an "unknown" health status — never a silent OK.

import { getServiceClient } from "./supabase";
import type { AnthropicFailureReason } from "./claude";

export type CronJob = "refresh-sources" | "deals-maintenance" | "refresh-buy-signals";

const KNOWN_JOBS: CronJob[] = ["refresh-sources", "deals-maintenance", "refresh-buy-signals"];

// Max age of the last SUCCESSFUL run before a job is considered unhealthy.
// refresh-sources runs every 4h → 5h allows one missed run + slack.
// deals-maintenance runs daily → 26h allows ~2h slack.
const FRESHNESS_WINDOW_MIN: Record<CronJob, number> = {
  "refresh-sources": 5 * 60,
  "deals-maintenance": 26 * 60,
  "refresh-buy-signals": 26 * 60,
};

const SAMPLE_ERROR_MAX = 300;
const WEBHOOK_TIMEOUT_MS = 3000;

interface RecordFields {
  ok: boolean;
  errors: number;
  sample_error?: string | null;
  failure_reason?: AnthropicFailureReason | null;
  summary: Record<string, unknown>;
  startedAtMs: number;
}

// Collapse whitespace/newlines and truncate so a huge provider error
// can't produce an oversized alert payload or a messy DB row.
function sanitizeError(s: string | null | undefined): string | null {
  if (!s) return null;
  const cleaned = s.replace(/\s+/g, " ").trim();
  return cleaned.length > 0 ? cleaned.slice(0, SAMPLE_ERROR_MAX) : null;
}

function isMissingTable(message: string): boolean {
  return /does not exist/i.test(message);
}

/** Best-effort: persist one cron run. Never throws. */
export async function recordCronRun(job: CronJob, f: RecordFields): Promise<void> {
  try {
    const supa = getServiceClient();
    const { error } = await supa.from("cron_runs").insert({
      job,
      ok: f.ok,
      errors: f.errors ?? 0,
      sample_error: sanitizeError(f.sample_error),
      failure_reason: f.failure_reason ?? null,
      summary: f.summary ?? {},
      started_at: new Date(f.startedAtMs).toISOString(),
      finished_at: new Date().toISOString(),
      duration_ms: Date.now() - f.startedAtMs,
    });
    if (error) console.warn(`[cron-runs] record ${job} failed: ${error.message}`);
  } catch (e: unknown) {
    console.warn(`[cron-runs] record ${job} threw:`, e instanceof Error ? e.message : String(e));
  }
}

/**
 * Best-effort: alert on a failed/errored run if ALERT_WEBHOOK_URL is set.
 * A run is healthy only when ok && errors === 0, so we alert on the exact
 * incident shape (ok:true, errors>0) too. Bounded by a short timeout so a
 * slow webhook can't delay cron completion. Never throws.
 */
export async function maybeAlert(
  job: CronJob,
  f: { ok: boolean; errors: number; sample_error?: string | null }
): Promise<void> {
  try {
    if (f.ok && f.errors === 0) return; // healthy — nothing to alert
    const url = process.env.ALERT_WEBHOOK_URL;
    if (!url) return;
    const safe = sanitizeError(f.sample_error);
    const text = `🚨 DeepIntel cron "${job}" failed — ok=${f.ok} errors=${f.errors}${safe ? `: ${safe}` : ""}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), WEBHOOK_TIMEOUT_MS);
    try {
      // fetch() does NOT throw on 4xx/5xx — capture the response so a bad
      // webhook URL or a rejected payload is at least visible in logs.
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: ctrl.signal,
      });
      if (!res.ok) {
        console.warn(`[cron-runs] alert ${job} webhook returned HTTP ${res.status}`);
      }
    } finally {
      clearTimeout(timer);
    }
  } catch (e: unknown) {
    console.warn(`[cron-runs] alert ${job} threw:`, e instanceof Error ? e.message : String(e));
  }
}

/** Record the run and fire any alert in one call. Never throws. */
export async function finalizeCronRun(job: CronJob, f: RecordFields): Promise<void> {
  await recordCronRun(job, f);
  await maybeAlert(job, { ok: f.ok, errors: f.errors, sample_error: f.sample_error });
}

export type JobStatus = "healthy" | "unhealthy" | "unknown";

export interface JobHealth {
  job: CronJob;
  status: JobStatus;
  last_run_at: string | null;
  last_success_at: string | null;
  minutes_since_success: number | null;
  last_ok: boolean | null;
  // Safe classification is mapped to public human-readable text only when
  // the job is unhealthy. Raw details remain behind the CRON_SECRET.
  failure_reason: AnthropicFailureReason | null;
  errors: number | null;
  sample_error: string | null;
  summary: Record<string, unknown> | null;
}

export interface CronHealth {
  jobs: JobHealth[];
}

function unknownJob(job: CronJob): JobHealth {
  return {
    job,
    status: "unknown",
    last_run_at: null,
    last_success_at: null,
    minutes_since_success: null,
    last_ok: null,
    errors: null,
    sample_error: null,
    failure_reason: null,
    summary: null,
  };
}

/**
 * Per-job health. A job is "healthy" only when the LATEST run itself
 * succeeded (ok = true AND errors = 0) AND a successful run exists within
 * the freshness window — so a failure right after a recent success flips
 * to unhealthy immediately, instead of staying green until the window
 * lapses. A missing table, missing service key, or zero rows yields
 * "unknown". Callers treat both unhealthy AND unknown as not-OK.
 */
export async function getCronHealth(): Promise<CronHealth> {
  let supa: ReturnType<typeof getServiceClient>;
  try {
    supa = getServiceClient();
  } catch (e: unknown) {
    console.warn(`[cron-runs] health: no service client:`, e instanceof Error ? e.message : String(e));
    return { jobs: KNOWN_JOBS.map(unknownJob) };
  }
  const jobs: JobHealth[] = [];
  for (const job of KNOWN_JOBS) {
    jobs.push(await getJobHealth(supa, job));
  }
  return { jobs };
}

async function getJobHealth(
  supa: ReturnType<typeof getServiceClient>,
  job: CronJob
): Promise<JobHealth> {
  try {
    // Latest run of any outcome.
    const { data: latestRows, error: latestErr } = await supa
      .from("cron_runs")
      .select("ok, errors, sample_error, failure_reason, summary, finished_at")
      .eq("job", job)
      .order("finished_at", { ascending: false })
      .limit(1);
    if (latestErr) {
      if (!isMissingTable(latestErr.message)) {
        console.warn(`[cron-runs] health ${job} latest err: ${latestErr.message}`);
      }
      return unknownJob(job);
    }
    const latest = (latestRows && latestRows[0]) || null;
    if (!latest) return unknownJob(job); // no rows yet → unknown, not OK

    // Latest SUCCESSFUL run: ok = true AND errors = 0.
    const { data: successRows } = await supa
      .from("cron_runs")
      .select("finished_at")
      .eq("job", job)
      .eq("ok", true)
      .eq("errors", 0)
      .order("finished_at", { ascending: false })
      .limit(1);
    const lastSuccessAt = (successRows && successRows[0]?.finished_at) || null;

    const minutesSince = lastSuccessAt
      ? Math.floor((Date.now() - new Date(lastSuccessAt).getTime()) / 60000)
      : null;
    // Require the latest run itself to have succeeded, not just *some* recent
    // success — otherwise a failed/errored run right after a good one would
    // still report healthy/200 until the freshness window expired.
    const latestSucceeded = latest.ok === true && latest.errors === 0;
    const healthy =
      latestSucceeded && minutesSince !== null && minutesSince <= FRESHNESS_WINDOW_MIN[job];

    return {
      job,
      status: healthy ? "healthy" : "unhealthy",
      last_run_at: latest.finished_at ?? null,
      last_success_at: lastSuccessAt,
      minutes_since_success: minutesSince,
      last_ok: typeof latest.ok === "boolean" ? latest.ok : null,
      errors: typeof latest.errors === "number" ? latest.errors : null,
      sample_error: latest.sample_error ?? null,
      failure_reason: latest.failure_reason ?? null,
      summary: (latest.summary as Record<string, unknown>) ?? null,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!isMissingTable(msg)) console.warn(`[cron-runs] health ${job} threw: ${msg}`);
    return unknownJob(job);
  }
}
