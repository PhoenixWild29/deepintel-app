"use client";

// Revenue Engine tab.
// Spec: Strategic_Revenue_Engine/Strategic_Revenue_Engine_Prototype_Spec.md
//
// RE-1 shipped: tab, prospect picker, Strategy.md pane (read-only).
// RE-2 (this PR): Implementation.md generator wired up — pick a prospect,
//   the brief generates from real signal + Strategy.md and renders.
// RE-3 (next): Outreach.mds generator + approval gate.

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

interface Prospect {
  item_id: string;
  headline: string;
  ai_summary: string | null;
  published_at: string;
  source_name: string | null;
  account_id: string | null;
  account_name: string | null;
}

type ImplementationStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error"
  | "ineligible"
  | "not_found";

interface ImplementationDraft {
  item_id: string;
  markdown: string | null;
  status: ImplementationStatus;
  duration_ms?: number;
}

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function ProspectCard({
  prospect,
  selected,
  onSelect,
}: {
  prospect: Prospect;
  selected: boolean;
  onSelect: () => void;
}) {
  const isLinked = !!prospect.account_name;
  const headerLabel = isLinked
    ? prospect.account_name
    : "Investment signal · account not linked";
  return (
    <button
      type="button"
      onClick={onSelect}
      className={`text-left p-4 rounded-xl border transition-all w-full ${
        selected
          ? "bg-stadium-panelHover border-accent-blue ring-1 ring-accent-blue/40"
          : "bg-stadium-panel border-stadium-border hover:bg-stadium-panelHover hover:border-accent-blue/40"
      }`}
    >
      <div className="flex items-center gap-2 flex-wrap mb-1.5">
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${
            isLinked
              ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
              : "bg-stadium-bg/60 text-stadium-muted border-stadium-border"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full mr-1.5 ${
              isLinked ? "bg-cyan-400" : "bg-stadium-muted"
            }`}
          ></span>
          {headerLabel}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
          {timeAgo(prospect.published_at)}
        </span>
        {prospect.source_name && (
          <span className="text-[10px] uppercase tracking-wider text-stadium-muted">
            · {prospect.source_name}
          </span>
        )}
      </div>
      <h3 className="text-sm font-semibold text-white leading-snug mb-1">
        {prospect.headline}
      </h3>
      {prospect.ai_summary && (
        <p className="text-xs text-stadium-text/70 leading-relaxed line-clamp-2">
          {prospect.ai_summary}
        </p>
      )}
    </button>
  );
}

function MarkdownPane({
  title,
  subtitle,
  body,
  loading,
  error,
  emptyState,
}: {
  title: string;
  subtitle?: string;
  body?: string | null;
  loading?: boolean;
  error?: string | null;
  emptyState?: string;
}) {
  return (
    <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5 flex flex-col min-h-[400px]">
      <div className="flex items-baseline justify-between mb-3 pb-3 border-b border-stadium-border">
        <h2 className="font-display text-lg tracking-widest text-white">{title}</h2>
        {subtitle && (
          <span className="text-[10px] uppercase tracking-widest text-stadium-muted font-mono">
            {subtitle}
          </span>
        )}
      </div>
      <div className="flex-1 overflow-auto text-sm text-stadium-text/90">
        {loading && <div className="text-stadium-muted text-xs italic">Loading…</div>}
        {error && <div className="text-red-300 text-xs italic">{error}</div>}
        {!loading && !error && body && (
          <div className="markdown-body space-y-3">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{body}</ReactMarkdown>
          </div>
        )}
        {!loading && !error && !body && emptyState && (
          <div className="text-stadium-muted text-xs italic">{emptyState}</div>
        )}
      </div>
    </div>
  );
}

function statusLabel(s: ImplementationStatus): string {
  switch (s) {
    case "timeout": return "[timeout]";
    case "parse_error": return "[parse error]";
    case "validation_error": return "[validation error]";
    case "ineligible": return "[ineligible]";
    case "not_found": return "[not found]";
    case "error": return "[error]";
    default: return "";
  }
}

export default function RevenueEngine() {
  const [prospects, setProspects] = useState<Prospect[]>([]);
  const [prospectsLoading, setProspectsLoading] = useState(true);
  const [prospectsError, setProspectsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [strategy, setStrategy] = useState<string | null>(null);
  const [strategyLoading, setStrategyLoading] = useState(true);
  const [strategyError, setStrategyError] = useState<string | null>(null);

  // Per-item Implementation.md results. Cache by item_id so re-picking
  // the same prospect doesn't re-fire the LLM call. inFlight tracks
  // which item_ids currently have an outstanding POST so rapid clicks
  // can't double-trigger generation.
  const [implByItem, setImplByItem] = useState<Record<string, ImplementationDraft>>({});
  const inFlightRef = useRef<Set<string>>(new Set());
  const [implLoadingFor, setImplLoadingFor] = useState<string | null>(null);
  const [implError, setImplError] = useState<string | null>(null);

  useEffect(() => {
    setProspectsLoading(true);
    fetch("/api/revenue-engine/prospects")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j;
      })
      .then((j) => {
        setProspects(j.prospects || []);
        setProspectsError(null);
      })
      .catch((e) => setProspectsError(e instanceof Error ? e.message : String(e)))
      .finally(() => setProspectsLoading(false));

    setStrategyLoading(true);
    fetch("/api/revenue-engine/strategy")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j;
      })
      .then((j) => {
        setStrategy(j.markdown || "");
        setStrategyError(null);
      })
      .catch((e) => setStrategyError(e instanceof Error ? e.message : String(e)))
      .finally(() => setStrategyLoading(false));
  }, []);

  // Kick off Implementation.md generation when a prospect gets selected.
  // Skip if we already have ANY result cached (success or failure) or
  // an in-flight POST for the same item_id. Caching failures here
  // prevents an infinite retry loop on persistent errors. Retry-after-
  // failure works via the card click handler: if the user clicks an
  // already-selected card that has a failed cached result, the click
  // handler clears the cache entry, which re-triggers this effect on
  // the next render. (Codex final-checklist: "re-pick should allow
  // retry after failure.")
  useEffect(() => {
    if (!selectedId) return;
    if (implByItem[selectedId]) return;
    if (inFlightRef.current.has(selectedId)) return;

    const itemId = selectedId;
    inFlightRef.current.add(itemId);
    setImplLoadingFor(itemId);
    setImplError(null);

    fetch("/api/revenue-engine/implementation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_id: itemId }),
    })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j as { markdown: string | null; status: ImplementationStatus; duration_ms: number };
      })
      .then((j) => {
        setImplByItem((prev) => ({
          ...prev,
          [itemId]: {
            item_id: itemId,
            markdown: j.markdown,
            status: j.status,
            duration_ms: j.duration_ms,
          },
        }));
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        setImplError(msg);
        setImplByItem((prev) => ({
          ...prev,
          [itemId]: { item_id: itemId, markdown: null, status: "error" },
        }));
      })
      .finally(() => {
        inFlightRef.current.delete(itemId);
        setImplLoadingFor((cur) => (cur === itemId ? null : cur));
      });
  }, [selectedId, implByItem]);

  const selected = prospects.find((p) => p.item_id === selectedId) ?? null;
  const currentImpl = selectedId ? implByItem[selectedId] : null;
  const implLoading = implLoadingFor !== null && implLoadingFor === selectedId;

  return (
    <div className="space-y-6">
      <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
        <h1 className="font-display text-3xl tracking-wide text-white mb-1">REVENUE ENGINE</h1>
        <p className="text-sm text-stadium-text/70">
          External outreach generation.{" "}
          <span className="text-accent-gold font-semibold">In prototype.</span>{" "}
          Pick a real prospect from the live data, see SportsBiz capability grounding, and
          (in the next two PRs) generate a per-prospect brief and a capability-grounded
          outreach draft.
        </p>
      </div>

      {/* Prospect picker */}
      <div>
        <div className="flex items-center gap-3 mb-3">
          <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
          <h2 className="font-display text-xl tracking-widest text-white">PICK A PROSPECT</h2>
          {!prospectsLoading && !prospectsError && (
            <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
              {prospects.length} real {prospects.length === 1 ? "candidate" : "candidates"} from
              the investment signal stream
            </span>
          )}
        </div>
        {prospectsLoading && (
          <div className="text-stadium-muted text-xs italic">Loading real candidates…</div>
        )}
        {prospectsError && (
          <div className="text-red-300 text-xs italic">Could not load prospects: {prospectsError}</div>
        )}
        {!prospectsLoading && !prospectsError && prospects.length === 0 && (
          <div className="text-stadium-muted text-xs italic">
            No sports-tech investment signals yet. Run the source refresh cron or check back
            after the next pipeline run. (No fixtures, no fake prospects — the picker only
            shows real items from the live data.)
          </div>
        )}
        {!prospectsLoading && !prospectsError && prospects.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {prospects.map((p) => (
              <ProspectCard
                key={p.item_id}
                prospect={p}
                selected={p.item_id === selectedId}
                onSelect={() => {
                  // If the user re-clicks the same card that's
                  // currently selected AND its cached result is a
                  // failure, clear the cache so the generation effect
                  // re-fires for a retry. Successful cache entries
                  // stick (no point regenerating identical input).
                  if (p.item_id === selectedId) {
                    const cur = implByItem[p.item_id];
                    if (cur && cur.status !== "ok") {
                      setImplByItem((prev) => {
                        const next = { ...prev };
                        delete next[p.item_id];
                        return next;
                      });
                      setImplError(null);
                    }
                    return;
                  }
                  setSelectedId(p.item_id);
                }}
              />
            ))}
          </div>
        )}
      </div>

      {/* Three panes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <MarkdownPane
          title="STRATEGY.MD"
          subtitle="Read-only · from the Plan"
          body={strategy}
          loading={strategyLoading}
          error={strategyError}
        />
        <MarkdownPane
          title="IMPLEMENTATION.MD"
          subtitle={
            selected
              ? currentImpl?.status === "ok"
                ? `Generated · ${currentImpl.duration_ms ? Math.round(currentImpl.duration_ms / 100) / 10 + "s" : "ok"}`
                : implLoading
                  ? "Generating brief…"
                  : currentImpl
                    ? `Generator unavailable ${statusLabel(currentImpl.status)}`
                    : "Per-prospect brief"
              : "Per-prospect brief"
          }
          body={currentImpl?.status === "ok" ? currentImpl.markdown : null}
          loading={implLoading}
          error={
            implError ||
            (currentImpl && currentImpl.status !== "ok"
              ? `Generator unavailable ${statusLabel(currentImpl.status)} — click this prospect's card again to retry.`
              : null)
          }
          emptyState={
            !selected
              ? "Pick a prospect above to generate a real Implementation.md brief grounded in Strategy.md and the prospect's signal."
              : undefined
          }
        />
        <MarkdownPane
          title="OUTREACH.MDS"
          subtitle="Email draft"
          body={null}
          emptyState={
            selected
              ? "Generator arrives in RE-3."
              : "Select a prospect above. Outreach generator arrives in RE-3."
          }
        />
      </div>

      {/* Approval gate placeholder */}
      <div className="bg-stadium-panel border border-stadium-border rounded-xl p-4">
        <div className="text-[10px] font-display tracking-widest text-stadium-muted mb-2">
          APPROVAL GATE
        </div>
        <div className="flex items-center gap-3 mb-2 opacity-50 cursor-not-allowed">
          <input type="checkbox" disabled className="w-4 h-4 accent-accent-blue" />
          <label className="text-xs text-stadium-text/80">
            I confirm every claim in this outreach is grounded in Strategy.md
          </label>
        </div>
        <button
          type="button"
          disabled
          className="text-xs uppercase tracking-widest font-display px-4 py-2 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-muted opacity-50 cursor-not-allowed"
        >
          Send (locked)
        </button>
        <div className="text-[10px] uppercase tracking-wider text-stadium-muted mt-3 italic">
          No actual email is sent in this prototype. Approval gate wires up in RE-3.
        </div>
      </div>
    </div>
  );
}
