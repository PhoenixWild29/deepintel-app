"use client";

// SD-3 Version history tab.
//
// Lists every strategy_versions row newest first, shows status pills,
// click-to-expand detail with full rendered_markdown, and (Reviewer
// only) an Approve / Set-as-canonical action that calls the
// /api/strategy-admin/versions/[id]/approve route.
//
// Read endpoints (admin OR reviewer): GET versions list and
// GET versions/[id]. Write endpoint (reviewer only): POST approve.

import { useEffect, useMemo, useState } from "react";

import type { StrategyVersion, StrategyVersionSummary } from "@/types";

interface StrategyAdminHistoryTabProps {
  isReviewer: boolean;
}

const STATUS_BADGE: Record<StrategyVersionSummary["status"], string> = {
  draft: "bg-amber-500/15 border-amber-500/40 text-amber-200",
  approved: "bg-emerald-500/15 border-emerald-500/40 text-emerald-200",
  archived: "bg-stadium-bg/60 border-stadium-border text-stadium-muted",
};

function bumpVersion(prev: string | null): string {
  // Suggest next minor version (vX.Y -> vX.(Y+1)). Fall back to v0.2
  // when the prior is unparseable or null.
  if (!prev) return "v0.2";
  const m = prev.match(/^v(\d+)\.(\d+)$/);
  if (!m) return "v0.2";
  const major = parseInt(m[1], 10);
  const minor = parseInt(m[2], 10);
  return `v${major}.${minor + 1}`;
}

function fmtTimestamp(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

export default function StrategyAdminHistoryTab({
  isReviewer,
}: StrategyAdminHistoryTabProps) {
  const [versions, setVersions] = useState<StrategyVersionSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<StrategyVersion | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  const [approveNotes, setApproveNotes] = useState("");
  const [approveVersionNumber, setApproveVersionNumber] = useState("");

  const currentCanonical = useMemo(
    () => versions?.find((v) => v.status === "approved") ?? null,
    [versions]
  );

  const refresh = async () => {
    setListError(null);
    try {
      const res = await fetch("/api/strategy-admin/versions", {
        cache: "no-store",
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setListError(
          (typeof j.error === "string" ? j.error : null) ?? `HTTP ${res.status}`
        );
        return;
      }
      const arr = (j.versions as StrategyVersionSummary[]) ?? [];
      setVersions(arr);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setListError(msg);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const openDetail = async (id: string) => {
    setOpenId(id);
    setDetail(null);
    setDetailError(null);
    setApproveError(null);
    setApproveNotes("");
    setDetailLoading(true);
    try {
      const res = await fetch(
        `/api/strategy-admin/versions/${encodeURIComponent(id)}`,
        { cache: "no-store" }
      );
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setDetailError(
          (typeof j.error === "string" ? j.error : null) ?? `HTTP ${res.status}`
        );
        return;
      }
      const v = j.version as StrategyVersion;
      setDetail(v);
      // Pre-fill next-version suggestion based on the current canonical.
      if (v.status === "draft") {
        setApproveVersionNumber(
          bumpVersion(currentCanonical?.version_number ?? null)
        );
      } else if (v.status === "archived" && v.version_number) {
        setApproveVersionNumber(v.version_number);
      } else {
        setApproveVersionNumber("");
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setDetailError(msg);
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetail = () => {
    setOpenId(null);
    setDetail(null);
    setDetailError(null);
    setApproveError(null);
  };

  const approve = async () => {
    if (!detail) return;
    setApproving(true);
    setApproveError(null);
    try {
      const res = await fetch(
        `/api/strategy-admin/versions/${encodeURIComponent(detail.id)}/approve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version_number: approveVersionNumber.trim(),
            approval_notes: approveNotes.trim() || null,
          }),
        }
      );
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg =
          (typeof j.error === "string" ? j.error : null) ?? `HTTP ${res.status}`;
        const detailMsg =
          typeof j.detail === "string" ? ` — ${j.detail}` : "";
        setApproveError(`${msg}${detailMsg}`);
        return;
      }
      await refresh();
      closeDetail();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setApproveError(msg);
    } finally {
      setApproving(false);
    }
  };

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
    <div className="space-y-3">
      {(versions ?? []).length === 0 ? (
        <div className="text-xs uppercase tracking-wider text-stadium-muted font-mono">
          No versions on file.
        </div>
      ) : (
        <div className="space-y-2">
          {(versions ?? []).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => openDetail(v.id)}
              className="w-full text-left bg-stadium-panel border border-stadium-border hover:border-accent-blue/50 rounded-xl p-4 transition-colors"
            >
              <div className="flex items-baseline justify-between flex-wrap gap-2">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="font-display text-base tracking-widest text-white">
                    {v.version_number ?? "(no version)"}
                  </span>
                  <span
                    className={`text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded border ${STATUS_BADGE[v.status]}`}
                  >
                    {v.status}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                    {v.rendered_markdown_length} chars
                  </span>
                </div>
                <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                  {fmtTimestamp(v.created_at)}
                </span>
              </div>
              <div className="text-[11px] text-stadium-text/70 font-mono mt-2 space-y-0.5">
                <div>
                  author: {v.author_persona_id ?? "—"} · approver:{" "}
                  {v.approver_persona_id ?? "—"}
                </div>
                <div>
                  approved: {fmtTimestamp(v.approved_at)} · archived:{" "}
                  {fmtTimestamp(v.archived_at)}
                </div>
                {v.approval_notes && (
                  <div className="italic text-stadium-muted">
                    notes: {v.approval_notes}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {openId && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
          onClick={closeDetail}
        >
          <div
            className="bg-stadium-panel border border-stadium-border rounded-2xl max-w-3xl w-full p-6 my-8 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-baseline justify-between flex-wrap gap-2">
              <h2 className="font-display text-xl tracking-widest text-white">
                {detail
                  ? `${detail.version_number ?? "(no version)"} · ${detail.status}`
                  : "Loading…"}
              </h2>
              <button
                type="button"
                onClick={closeDetail}
                className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
              >
                Close
              </button>
            </div>

            {detailLoading && (
              <div className="text-xs uppercase tracking-wider text-stadium-muted font-mono">
                Loading detail…
              </div>
            )}
            {detailError && (
              <div className="bg-red-500/10 border border-red-500/40 text-red-300 rounded-xl p-3 text-sm">
                {detailError}
              </div>
            )}

            {detail && (
              <>
                <div className="text-[11px] text-stadium-text/70 font-mono space-y-0.5">
                  <div>id: {detail.id}</div>
                  <div>correlation: {detail.agent_correlation_id}</div>
                  <div>
                    author: {detail.author_persona_id ?? "—"} · approver:{" "}
                    {detail.approver_persona_id ?? "—"}
                  </div>
                  <div>
                    created: {fmtTimestamp(detail.created_at)} · approved:{" "}
                    {fmtTimestamp(detail.approved_at)} · archived:{" "}
                    {fmtTimestamp(detail.archived_at)}
                  </div>
                </div>

                <details className="bg-stadium-bg/60 border border-stadium-border rounded-lg p-3">
                  <summary className="cursor-pointer text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                    Rendered markdown ({detail.rendered_markdown.length} chars)
                  </summary>
                  <pre className="whitespace-pre-wrap text-xs text-stadium-text/80 font-mono mt-3">
                    {detail.rendered_markdown}
                  </pre>
                </details>

                {isReviewer &&
                  (detail.status === "draft" || detail.status === "archived") && (
                    <div className="bg-stadium-bg/60 border border-stadium-border rounded-lg p-4 space-y-3">
                      <div className="font-display text-sm tracking-widest text-white">
                        {detail.status === "draft"
                          ? "APPROVE DRAFT"
                          : "SET AS CANONICAL"}
                      </div>
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                          Version number
                        </label>
                        <input
                          type="text"
                          value={approveVersionNumber}
                          onChange={(e) => setApproveVersionNumber(e.target.value)}
                          placeholder="vMAJOR.MINOR (e.g. v0.2)"
                          className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                          Approval notes (optional)
                        </label>
                        <textarea
                          value={approveNotes}
                          onChange={(e) => setApproveNotes(e.target.value)}
                          rows={3}
                          className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
                        />
                      </div>
                      {approveError && (
                        <div className="text-xs text-red-300 font-mono">
                          {approveError}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={approve}
                        disabled={approving || approveVersionNumber.trim() === ""}
                        className="text-[11px] uppercase tracking-widest font-display px-4 py-2 rounded-lg bg-accent-blue text-stadium-bg border border-accent-blue hover:bg-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {approving
                          ? "Approving…"
                          : detail.status === "draft"
                          ? "Approve as canonical"
                          : "Set as canonical"}
                      </button>
                    </div>
                  )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
