"use client";

// SD-3 Diff view tab.
//
// Two version pickers + a unified line-level diff. Default selection
// is current draft (newest one) on the left and current canonical on
// the right; falls back gracefully when no draft exists. Diff is
// computed client-side via a small LCS line-diff routine — keeps
// dependency footprint clean (no new npm packages for this PR).

import { useEffect, useMemo, useState } from "react";

import type { StrategyVersion, StrategyVersionSummary } from "@/types";

interface StrategyAdminDiffTabProps {
  initialCanonicalId: string;
}

type DiffOp = "same" | "add" | "del";
interface DiffLine {
  op: DiffOp;
  text: string;
}

// LCS-based line diff. Inputs are line arrays; output is a sequence of
// {same|add|del}. Cost O(N*M) in cells — Strategy.md sits ~300 lines
// max, so 300x300 = 90k cells — instant in browser. If a future
// Strategy grows past ~2000 lines we'd swap in Myers; not a concern
// for v0.x.
function diffLines(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i..] and b[j..]
  const dp: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: "same", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ op: "del", text: a[i] });
      i++;
    } else {
      out.push({ op: "add", text: b[j] });
      j++;
    }
  }
  while (i < n) out.push({ op: "del", text: a[i++] });
  while (j < m) out.push({ op: "add", text: b[j++] });
  return out;
}

function fmtLabel(v: StrategyVersionSummary): string {
  const ver = v.version_number ?? "(no version)";
  return `${ver} · ${v.status} · ${new Date(v.created_at).toLocaleDateString()}`;
}

export default function StrategyAdminDiffTab({
  initialCanonicalId,
}: StrategyAdminDiffTabProps) {
  const [versions, setVersions] = useState<StrategyVersionSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [leftId, setLeftId] = useState<string>("");
  const [rightId, setRightId] = useState<string>("");
  const [leftVersion, setLeftVersion] = useState<StrategyVersion | null>(null);
  const [rightVersion, setRightVersion] = useState<StrategyVersion | null>(null);
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [loadingLeft, setLoadingLeft] = useState(false);
  const [loadingRight, setLoadingRight] = useState(false);

  // Initial list load + smart default selection: latest draft (left)
  // vs current canonical (right). If no draft exists, fall back to
  // the most recent archived row vs canonical.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/strategy-admin/versions", {
          cache: "no-store",
        });
        const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          if (!cancelled) {
            setListError(
              (typeof j.error === "string" ? j.error : null) ??
                `HTTP ${res.status}`
            );
          }
          return;
        }
        const arr = ((j.versions as StrategyVersionSummary[]) ?? []).slice();
        if (cancelled) return;
        setVersions(arr);

        const draft = arr.find((v) => v.status === "draft");
        const canonical =
          arr.find((v) => v.id === initialCanonicalId) ??
          arr.find((v) => v.status === "approved") ??
          null;
        const archivedFallback = arr.find((v) => v.status === "archived");
        const leftPick = draft ?? archivedFallback ?? canonical;
        const rightPick = canonical ?? leftPick;
        if (leftPick) setLeftId(leftPick.id);
        if (rightPick) setRightId(rightPick.id);
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : String(e);
          setListError(msg);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialCanonicalId]);

  useEffect(() => {
    if (!leftId) {
      setLeftVersion(null);
      return;
    }
    let cancelled = false;
    setLoadingLeft(true);
    (async () => {
      try {
        const res = await fetch(
          `/api/strategy-admin/versions/${encodeURIComponent(leftId)}`,
          { cache: "no-store" }
        );
        const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (cancelled) return;
        if (!res.ok) {
          setBodyError(
            (typeof j.error === "string" ? j.error : null) ??
              `HTTP ${res.status} (left)`
          );
          return;
        }
        setLeftVersion(j.version as StrategyVersion);
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : String(e);
          setBodyError(`left: ${msg}`);
        }
      } finally {
        if (!cancelled) setLoadingLeft(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leftId]);

  useEffect(() => {
    if (!rightId) {
      setRightVersion(null);
      return;
    }
    let cancelled = false;
    setLoadingRight(true);
    (async () => {
      try {
        const res = await fetch(
          `/api/strategy-admin/versions/${encodeURIComponent(rightId)}`,
          { cache: "no-store" }
        );
        const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (cancelled) return;
        if (!res.ok) {
          setBodyError(
            (typeof j.error === "string" ? j.error : null) ??
              `HTTP ${res.status} (right)`
          );
          return;
        }
        setRightVersion(j.version as StrategyVersion);
      } catch (e) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : String(e);
          setBodyError(`right: ${msg}`);
        }
      } finally {
        if (!cancelled) setLoadingRight(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [rightId]);

  const diff = useMemo<DiffLine[] | null>(() => {
    if (!leftVersion || !rightVersion) return null;
    const a = leftVersion.rendered_markdown.split(/\r?\n/);
    const b = rightVersion.rendered_markdown.split(/\r?\n/);
    return diffLines(a, b);
  }, [leftVersion, rightVersion]);

  const summary = useMemo(() => {
    if (!diff) return null;
    let adds = 0;
    let dels = 0;
    for (const l of diff) {
      if (l.op === "add") adds++;
      else if (l.op === "del") dels++;
    }
    return { adds, dels };
  }, [diff]);

  if (versions === null && !listError) {
    return (
      <div className="text-xs uppercase tracking-wider text-stadium-muted font-mono">
        Loading versions…
      </div>
    );
  }

  if (listError) {
    return (
      <div className="bg-red-500/10 border border-red-500/40 text-red-300 rounded-xl p-4 text-sm">
        Could not load versions — {listError}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
            Left (older / draft)
          </label>
          <select
            value={leftId}
            onChange={(e) => setLeftId(e.target.value)}
            className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 font-mono"
          >
            <option value="">—</option>
            {(versions ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {fmtLabel(v)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
            Right (newer / canonical)
          </label>
          <select
            value={rightId}
            onChange={(e) => setRightId(e.target.value)}
            className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 font-mono"
          >
            <option value="">—</option>
            {(versions ?? []).map((v) => (
              <option key={v.id} value={v.id}>
                {fmtLabel(v)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {bodyError && (
        <div className="bg-red-500/10 border border-red-500/40 text-red-300 rounded-xl p-3 text-sm">
          {bodyError}
        </div>
      )}

      {summary && (
        <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
          +{summary.adds} added · -{summary.dels} removed
        </div>
      )}

      {(loadingLeft || loadingRight) && (
        <div className="text-xs uppercase tracking-wider text-stadium-muted font-mono">
          Loading bodies…
        </div>
      )}

      {diff && (
        <pre className="bg-stadium-bg/60 border border-stadium-border rounded-lg p-3 text-xs font-mono whitespace-pre-wrap leading-relaxed max-h-[60vh] overflow-y-auto">
          {diff.map((line, idx) => {
            if (line.op === "same") {
              return (
                <div key={idx} className="text-stadium-text/70">
                  {"  "}
                  {line.text}
                </div>
              );
            }
            if (line.op === "add") {
              return (
                <div key={idx} className="text-emerald-300 bg-emerald-500/10">
                  {"+ "}
                  {line.text}
                </div>
              );
            }
            return (
              <div key={idx} className="text-red-300 bg-red-500/10">
                {"- "}
                {line.text}
              </div>
            );
          })}
        </pre>
      )}
    </div>
  );
}
