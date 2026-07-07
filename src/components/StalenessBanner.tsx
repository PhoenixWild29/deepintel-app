"use client";

import { useEffect, useState } from "react";

// Public shape from GET /api/health (detail fields are secret-gated and
// intentionally absent here — we only read status + minutes_since_success).
interface HealthJob {
  job: string;
  status: "healthy" | "unhealthy" | "unknown";
  healthy: boolean;
  last_success_at: string | null;
  minutes_since_success: number | null;
}
interface HealthResponse {
  ok: boolean;
  checked_at: string;
  jobs: HealthJob[];
}

// minutes → "N minutes/hours/days ago". Null/unknown → "an unknown time ago".
function timeAgo(minutes: number | null): string {
  if (minutes === null || minutes < 0) return "an unknown time ago";
  if (minutes < 1) return "less than a minute ago";
  if (minutes < 60) {
    const n = Math.round(minutes);
    return `${n} minute${n === 1 ? "" : "s"} ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export default function StalenessBanner() {
  const [job, setJob] = useState<HealthJob | null>(null);

  useEffect(() => {
    let cancelled = false;
    // NOTE: /api/health returns HTTP 503 when any job is not healthy, but
    // the JSON body is still valid — always parse it, never gate on r.ok.
    fetch("/api/health")
      .then((r) => r.json())
      .then((j: HealthResponse) => {
        if (cancelled) return;
        const refresh = (j.jobs || []).find((x) => x.job === "refresh-sources") || null;
        setJob(refresh);
      })
      .catch(() => {
        // Network/parse failure → stay silent (don't cry wolf on a blip).
        if (!cancelled) setJob(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Trigger ONLY on an explicit "unhealthy" status. "unknown" (no cron_runs
  // table yet / cold start / no rows) and "healthy" render nothing, so a
  // fresh deploy doesn't show a false alarm. Key off the specific
  // refresh-sources job, not the top-level `ok`, so a deals-maintenance
  // hiccup never mislabels the intel feed as stale.
  if (!job || job.status !== "unhealthy") return null;

  return (
    <div
      role="status"
      className="mb-6 flex items-start gap-3 rounded-2xl border border-accent-gold/40 bg-stadium-panel px-5 py-4 shadow-[0_0_16px_rgba(0,180,216,0.08)]"
    >
      <span aria-hidden="true" className="text-accent-gold text-lg leading-none mt-0.5">⚠</span>
      <div>
        <div className="font-display tracking-widest text-sm text-accent-gold">
          INTEL FEED MAY BE STALE
        </div>
        <p className="mt-1 text-sm text-stadium-text/80 leading-relaxed">
          Intel feed last refreshed{" "}
          <span className="text-accent-gold font-semibold">{timeAgo(job.minutes_since_success)}</span>
          {" "}— a scheduled refresh may have stalled. Items shown may be out of date.
        </p>
      </div>
    </div>
  );
}
