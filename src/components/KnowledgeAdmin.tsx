"use client";

// Order 4 Knowledge Admin client surface.
//
// Two responsibilities:
//   1. Path B ingest form — source_kind picker + title + body
//      markdown + optional source_url / internal_doc_tag. Submits
//      to POST /api/knowledge-admin/ingest. Rows land as 'reviewed'.
//   2. Recent corpus list — last 50 rows with verification badges
//      and (for unverified/reviewed rows) an "Acknowledge canonical"
//      button that POSTs to /api/knowledge-admin/acknowledge.
//
// Path C (promotion of items -> corpus) is a separate flow that
// surfaces from the items detail view, not this page. The
// /api/knowledge-admin/promote route is wired but the UI affordance
// for it lives elsewhere.

import Link from "next/link";
import { useMemo, useState } from "react";

import type {
  KnowledgeSourceKind,
  KnowledgeVerificationStatus,
  PersonaId,
} from "@/types";

const SOURCE_KINDS: { value: KnowledgeSourceKind; label: string; helper: string }[] = [
  {
    value: "press_release",
    label: "Press release",
    helper:
      "Wire-service or official press releases. PR Newswire items are mirrored automatically (Path A); this form is for releases coming through other channels.",
  },
  {
    value: "deal_history",
    label: "Deal history",
    helper:
      "Multi-year sponsorship narratives, contract structures, renewal history. The chatbot will cite these when asked 'what has X sponsored'.",
  },
  {
    value: "terminology",
    label: "Terminology",
    helper:
      "Industry vocabulary definitions (upfront, AOR, Official Beer of, designation language). The synthesis prompt quotes these verbatim when relevant.",
  },
  {
    value: "case_study",
    label: "Case study",
    helper:
      "SportsBiz case studies and customer outcome stories. Future grounding input for Outreach.mds generation.",
  },
  {
    value: "internal_reference",
    label: "Internal reference",
    helper:
      "Internal documents and reference content. Tag carefully (internal_doc_tag) for forensic provenance.",
  },
];

const STATUS_BADGE: Record<KnowledgeVerificationStatus, string> = {
  unverified: "bg-amber-500/15 border-amber-500/40 text-amber-200",
  reviewed: "bg-cyan-500/15 border-cyan-500/40 text-cyan-200",
  canonical: "bg-emerald-500/15 border-emerald-500/40 text-emerald-200",
};

const TITLE_MAX = 280;
const BODY_MAX = 30_000;

interface RecentItem {
  id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  source_url: string | null;
  author_persona_id: PersonaId | null;
  source_item_id: string | null;
  verification_status: KnowledgeVerificationStatus;
  superseded_by: string | null;
  acknowledged_by: PersonaId | null;
  acknowledged_at: string | null;
  ingested_at: string;
  created_at: string;
}

interface KnowledgeAdminProps {
  persona: PersonaId;
  initialRecent: RecentItem[];
}

function fmtTimestamp(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

export default function KnowledgeAdmin({
  persona,
  initialRecent,
}: KnowledgeAdminProps) {
  const [recent, setRecent] = useState<RecentItem[]>(initialRecent);
  const [sourceKind, setSourceKind] = useState<KnowledgeSourceKind>("terminology");
  const [title, setTitle] = useState("");
  const [bodyMarkdown, setBodyMarkdown] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [internalDocTag, setInternalDocTag] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [acknowledging, setAcknowledging] = useState<string | null>(null);
  const [ackError, setAckError] = useState<string | null>(null);

  const titleLen = title.length;
  const bodyLen = bodyMarkdown.length;
  const submitDisabled =
    submitting ||
    title.trim().length === 0 ||
    bodyMarkdown.trim().length === 0 ||
    titleLen > TITLE_MAX ||
    bodyLen > BODY_MAX;

  const selectedKindHelper = useMemo(
    () => SOURCE_KINDS.find((k) => k.value === sourceKind)?.helper ?? "",
    [sourceKind]
  );

  const onIngest = async () => {
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      const res = await fetch("/api/knowledge-admin/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_kind: sourceKind,
          title: title.trim(),
          body_markdown: bodyMarkdown.trim(),
          source_url: sourceUrl.trim() || null,
          internal_doc_tag: internalDocTag.trim() || null,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg = (typeof j.error === "string" ? j.error : null) ?? `HTTP ${res.status}`;
        setSubmitMsg({ tone: "err", text: msg });
        return;
      }
      const id = String(j.inserted_id ?? "");
      setSubmitMsg({
        tone: "ok",
        text: `Reviewed row inserted (id ${id.slice(0, 8)}…). Acknowledge canonical below when ready.`,
      });
      // Optimistic prepend so the admin can see the new row land at
      // the top of the recent list without a refresh.
      setRecent((prev) => [
        {
          id,
          source_kind: sourceKind,
          title: title.trim(),
          source_url: sourceUrl.trim() || null,
          author_persona_id: persona,
          source_item_id: null,
          verification_status: "reviewed",
          superseded_by: null,
          acknowledged_by: null,
          acknowledged_at: null,
          ingested_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        },
        ...prev,
      ]);
      // Clear form (preserve source_kind selection for the next entry).
      setTitle("");
      setBodyMarkdown("");
      setSourceUrl("");
      setInternalDocTag("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setSubmitMsg({ tone: "err", text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  const onAcknowledge = async (id: string) => {
    setAcknowledging(id);
    setAckError(null);
    try {
      const res = await fetch("/api/knowledge-admin/acknowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg = (typeof j.error === "string" ? j.error : null) ?? `HTTP ${res.status}`;
        setAckError(msg);
        return;
      }
      setRecent((prev) =>
        prev.map((r) =>
          r.id === id
            ? {
                ...r,
                verification_status: "canonical" as const,
                acknowledged_by: persona,
                acknowledged_at: new Date().toISOString(),
              }
            : r
        )
      );
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setAckError(msg);
    } finally {
      setAcknowledging(null);
    }
  };

  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="font-display text-3xl tracking-wide text-white">
              KNOWLEDGE ADMIN
            </h1>
            <p className="text-xs uppercase tracking-wider text-stadium-muted font-mono mt-1">
              persona: {persona} · ingest + acknowledge corpus rows
            </p>
          </div>
          <Link
            href="/"
            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-panel transition-colors"
          >
            ← DeepIntel
          </Link>
        </div>

        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5 space-y-4">
          <div className="font-display text-base tracking-widest text-white">
            INGEST CORPUS ROW
          </div>
          <div>
            <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
              Source kind
            </label>
            <select
              value={sourceKind}
              onChange={(e) => setSourceKind(e.target.value as KnowledgeSourceKind)}
              disabled={submitting}
              className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 font-mono"
            >
              {SOURCE_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-stadium-text/70 mt-2">{selectedKindHelper}</p>
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                Title
              </label>
              <span className={`text-[10px] uppercase tracking-wider font-mono ${titleLen > TITLE_MAX ? "text-red-300" : "text-stadium-muted"}`}>
                {titleLen}/{TITLE_MAX}
              </span>
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={submitting}
              placeholder="e.g. Definition: upfront"
              className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
            />
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                Body (markdown)
              </label>
              <span className={`text-[10px] uppercase tracking-wider font-mono ${bodyLen > BODY_MAX ? "text-red-300" : "text-stadium-muted"}`}>
                {bodyLen}/{BODY_MAX}
              </span>
            </div>
            <textarea
              value={bodyMarkdown}
              onChange={(e) => setBodyMarkdown(e.target.value)}
              rows={10}
              disabled={submitting}
              placeholder="Paste the full reference content here. Markdown formatting allowed."
              className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                Source URL (optional)
              </label>
              <input
                type="text"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                disabled={submitting}
                placeholder="https://..."
                className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
              />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                Internal doc tag (optional)
              </label>
              <input
                type="text"
                value={internalDocTag}
                onChange={(e) => setInternalDocTag(e.target.value)}
                disabled={submitting}
                placeholder="e.g. confluence:sportsbiz/glossary"
                className="mt-1 w-full bg-stadium-bg border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
              />
            </div>
          </div>
          {submitMsg && (
            <div
              className={`text-xs font-mono p-3 rounded-lg border ${
                submitMsg.tone === "ok"
                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-200"
                  : "bg-red-500/10 border-red-500/40 text-red-300"
              }`}
            >
              {submitMsg.text}
            </div>
          )}
          <button
            type="button"
            onClick={onIngest}
            disabled={submitDisabled}
            className={`text-[11px] uppercase tracking-widest font-display px-4 py-2 rounded-lg border transition-colors ${
              submitDisabled
                ? "bg-stadium-bg border-stadium-border text-stadium-muted opacity-50 cursor-not-allowed"
                : "bg-accent-blue text-stadium-bg border-accent-blue hover:bg-cyan-400"
            }`}
          >
            {submitting ? "Ingesting…" : "Ingest as reviewed"}
          </button>
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono italic">
            Rows ingested through this form land as &quot;reviewed&quot; and are queryable
            immediately. Canonical promotion is a separate Acknowledge action below.
          </div>
        </div>

        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5 space-y-3">
          <div className="font-display text-base tracking-widest text-white">
            RECENT CORPUS ROWS ({recent.length})
          </div>
          {ackError && (
            <div className="text-xs font-mono p-3 rounded-lg border bg-red-500/10 border-red-500/40 text-red-300">
              {ackError}
            </div>
          )}
          {recent.length === 0 ? (
            <div className="text-xs uppercase tracking-wider text-stadium-muted font-mono">
              No corpus rows yet. Ingest one above, or wait for the next cron tick
              to mirror PR Newswire press releases.
            </div>
          ) : (
            <div className="space-y-2">
              {recent.map((r) => (
                <div
                  key={r.id}
                  className="bg-stadium-bg/60 border border-stadium-border rounded-lg p-3"
                >
                  <div className="flex items-baseline justify-between flex-wrap gap-2">
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span
                        className={`text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded border ${STATUS_BADGE[r.verification_status]}`}
                      >
                        {r.verification_status}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                        {r.source_kind}
                      </span>
                      {r.source_item_id && (
                        <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                          from-item:{r.source_item_id.slice(0, 8)}
                        </span>
                      )}
                      {r.superseded_by && (
                        <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                          superseded
                        </span>
                      )}
                    </div>
                    <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                      {fmtTimestamp(r.ingested_at)}
                    </span>
                  </div>
                  <div className="text-sm text-stadium-text mt-1.5 break-words">
                    {r.title}
                  </div>
                  <div className="flex items-center justify-between mt-2 flex-wrap gap-2">
                    <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                      author: {r.author_persona_id ?? "—"} · acked:{" "}
                      {r.acknowledged_by ?? "—"} ·{" "}
                      {fmtTimestamp(r.acknowledged_at)}
                    </div>
                    {r.verification_status !== "canonical" && !r.superseded_by && (
                      <button
                        type="button"
                        onClick={() => onAcknowledge(r.id)}
                        disabled={acknowledging === r.id}
                        className="text-[10px] uppercase tracking-widest font-display px-3 py-1 rounded border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/10 transition-colors disabled:opacity-50"
                      >
                        {acknowledging === r.id ? "Acking…" : "Acknowledge canonical"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
