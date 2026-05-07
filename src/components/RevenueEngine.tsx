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

type GenStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error"
  | "ineligible"
  | "not_found";

// Implementation and Outreach share the same status union; alias them
// so the UI's per-pane state machines look uniform.
type ImplementationStatus = GenStatus;
type OutreachStatus = GenStatus;

interface ImplementationDraft {
  item_id: string;
  markdown: string | null;
  status: ImplementationStatus;
  duration_ms?: number;
  // RE-3a: server-computed sha16 of the response markdown. The UI
  // threads this as `expected_implementation_hash` into the Outreach
  // call so the chain correlates by construction.
  result_hash?: string;
}

interface OutreachDraft {
  item_id: string;
  markdown: string | null;
  status: OutreachStatus;
  duration_ms?: number;
  result_hash?: string;
  implementation_md_hash?: string;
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

/**
 * CH-1: extract the body of "## Suggested outreach angle" from the
 * Implementation.md the client has cached. Returns the first non-empty
 * paragraph capped at 240 chars, or null if the section is missing or
 * empty. Sent with the approval POST so comms_history.angle_summary
 * grounds in real Implementation content rather than a server-derived
 * fallback.
 */
function extractAngleFromImplementation(md: string | null | undefined): string | null {
  if (!md) return null;
  const start = md.indexOf("## Suggested outreach angle");
  if (start === -1) return null;
  const after = md.slice(start + "## Suggested outreach angle".length);
  const nextHeadingIdx = after.indexOf("\n## ");
  const body = (nextHeadingIdx === -1 ? after : after.slice(0, nextHeadingIdx)).trim();
  if (!body) return null;
  const firstPara = body.split(/\n{2,}/)[0].trim();
  if (!firstPara) return null;
  return firstPara.length > 240 ? firstPara.slice(0, 240).trimEnd() + "…" : firstPara;
}

function statusLabel(s: GenStatus): string {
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
  const implInFlightRef = useRef<Set<string>>(new Set());
  const [implLoadingFor, setImplLoadingFor] = useState<string | null>(null);
  const [implError, setImplError] = useState<string | null>(null);

  // Per-item Outreach.mds results. Same cache + in-flight pattern as
  // Implementation. Outreach also carries hashes for the audit trail.
  // OutreachDraft already carries result_hash and implementation_md_hash
  // (RE-3a); the explicit Record type just keeps the cache shape clear.
  const [outreachByItem, setOutreachByItem] = useState<Record<string, OutreachDraft>>({});
  const outreachInFlightRef = useRef<Set<string>>(new Set());
  const [outreachLoadingFor, setOutreachLoadingFor] = useState<string | null>(null);
  const [outreachError, setOutreachError] = useState<string | null>(null);

  // Approval gate state, per item_id. `checked` toggles the checkbox;
  // `approved` flips when Send is clicked (UI-only state per spec).
  const [approvalByItem, setApprovalByItem] = useState<
    Record<string, { checked: boolean; approved: boolean }>
  >({});
  const [approvalSubmitting, setApprovalSubmitting] = useState(false);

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
    if (implInFlightRef.current.has(selectedId)) return;

    const itemId = selectedId;
    implInFlightRef.current.add(itemId);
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
        return j as {
          markdown: string | null;
          status: ImplementationStatus;
          duration_ms: number;
          result_hash?: string | null;
        };
      })
      .then((j) => {
        setImplByItem((prev) => ({
          ...prev,
          [itemId]: {
            item_id: itemId,
            markdown: j.markdown,
            status: j.status,
            duration_ms: j.duration_ms,
            result_hash: j.result_hash ?? undefined,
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
        implInFlightRef.current.delete(itemId);
        setImplLoadingFor((cur) => (cur === itemId ? null : cur));
      });
  }, [selectedId, implByItem]);

  // Outreach.mds generation chains off a successful Implementation.md.
  // RE-3a: requires impl.result_hash to be present. If a stale cached
  // Implementation entry is missing result_hash (e.g. UI loaded before
  // the deploy that started returning it), clear that entry so a
  // fresh Implementation generation kicks off and produces the hash.
  useEffect(() => {
    if (!selectedId) return;
    const impl = implByItem[selectedId];
    if (!impl || impl.status !== "ok" || !impl.markdown) return;
    if (!impl.result_hash) {
      // Stale pre-RE-3a cache. Drop it; the Implementation effect will
      // re-fire and produce a result_hash.
      setImplByItem((prev) => {
        const next = { ...prev };
        delete next[selectedId];
        return next;
      });
      return;
    }
    if (outreachByItem[selectedId]) return;
    if (outreachInFlightRef.current.has(selectedId)) return;

    const itemId = selectedId;
    const implementationMd = impl.markdown;
    const expectedImplementationHash = impl.result_hash;
    outreachInFlightRef.current.add(itemId);
    setOutreachLoadingFor(itemId);
    setOutreachError(null);

    fetch("/api/revenue-engine/outreach", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        item_id: itemId,
        implementation_md: implementationMd,
        expected_implementation_hash: expectedImplementationHash,
      }),
    })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j as {
          markdown: string | null;
          status: OutreachStatus;
          duration_ms: number;
          implementation_md_hash?: string;
          outreach_md_hash?: string | null;
          result_hash?: string | null;
        };
      })
      .then((j) => {
        setOutreachByItem((prev) => ({
          ...prev,
          [itemId]: {
            item_id: itemId,
            markdown: j.markdown,
            status: j.status,
            implementation_md_hash: j.implementation_md_hash,
            // Prefer the canonical RE-3a `result_hash`; fall back to
            // the legacy `outreach_md_hash` field for any in-flight
            // call that overlapped the deploy.
            result_hash: j.result_hash ?? j.outreach_md_hash ?? undefined,
          },
        }));
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        setOutreachError(msg);
        setOutreachByItem((prev) => ({
          ...prev,
          [itemId]: { item_id: itemId, markdown: null, status: "error" },
        }));
      })
      .finally(() => {
        outreachInFlightRef.current.delete(itemId);
        setOutreachLoadingFor((cur) => (cur === itemId ? null : cur));
      });
  }, [selectedId, implByItem, outreachByItem]);

  const selected = prospects.find((p) => p.item_id === selectedId) ?? null;
  const currentImpl = selectedId ? implByItem[selectedId] : null;
  const currentOutreach = selectedId ? outreachByItem[selectedId] : null;
  const implLoading = implLoadingFor !== null && implLoadingFor === selectedId;
  const outreachLoading = outreachLoadingFor !== null && outreachLoadingFor === selectedId;
  const currentApproval = selectedId ? approvalByItem[selectedId] : undefined;
  const approvalChecked = currentApproval?.checked ?? false;
  const approved = currentApproval?.approved ?? false;
  const sendEnabled =
    !!selectedId && currentOutreach?.status === "ok" && approvalChecked && !approved && !approvalSubmitting;

  const setApproval = (
    itemId: string,
    patch: Partial<{ checked: boolean; approved: boolean }>
  ) => {
    setApprovalByItem((prev) => {
      const existing = prev[itemId] ?? { checked: false, approved: false };
      return { ...prev, [itemId]: { ...existing, ...patch } };
    });
  };

  const onSendClick = async () => {
    if (!selectedId || !currentOutreach || currentOutreach.status !== "ok") return;
    if (!currentOutreach.markdown) return;
    setApprovalSubmitting(true);
    try {
      // CH-1: approval is now the substantive persistence point for
      // approved Outreach. We POST the full Outreach.mds plus the
      // angle extracted from the Implementation.md the client has
      // cached. Server validates sha16(outreach_md) === outreach_md_hash
      // before writing comms_history; the response includes
      // comms_history_id which CH-2 will use for the prior-touch panel.
      //
      // Optimistic flip is preserved so the emerald pill still renders
      // immediately, but the POST is now required for content
      // persistence — if it fails we revert the approval state and
      // surface the error so the user can retry.
      setApproval(selectedId, { approved: true });
      const outreachHash = currentOutreach.result_hash;
      const implHash = currentOutreach.implementation_md_hash;
      const implMd = currentImpl?.markdown ?? null;
      const angleSummary = extractAngleFromImplementation(implMd);

      const res = await fetch("/api/revenue-engine/approval", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: selectedId,
          implementation_md_hash: implHash,
          outreach_md_hash: outreachHash,
          outreach_md: currentOutreach.markdown,
          ...(angleSummary ? { angle_summary: angleSummary } : {}),
        }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        const msg = j?.error || `HTTP ${res.status}`;
        console.warn("[revenue-engine] approval POST failed:", msg);
        // Revert the optimistic flip and surface the error.
        setApproval(selectedId, { approved: false });
        setOutreachError(`Approval failed — ${msg}. Re-click Send to retry.`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[revenue-engine] approval POST threw:", msg);
      if (selectedId) setApproval(selectedId, { approved: false });
      setOutreachError(`Approval failed — ${msg}. Re-click Send to retry.`);
    } finally {
      setApprovalSubmitting(false);
    }
  };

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
                  // Re-click semantics (Codex tightener):
                  //  - Same card already selected:
                  //    * If Implementation failed → clear Implementation,
                  //      Outreach, and approval for that item and retrigger.
                  //    * If Implementation OK but Outreach failed → clear
                  //      ONLY Outreach + approval (avoid wasting an LLM
                  //      call to regenerate Implementation).
                  //    * If everything succeeded → no-op.
                  //  - Different card → just select; the new card starts
                  //    its own state cleanly.
                  if (p.item_id === selectedId) {
                    const impl = implByItem[p.item_id];
                    const out = outreachByItem[p.item_id];
                    if (impl && impl.status !== "ok") {
                      setImplByItem((prev) => {
                        const next = { ...prev };
                        delete next[p.item_id];
                        return next;
                      });
                      setOutreachByItem((prev) => {
                        const next = { ...prev };
                        delete next[p.item_id];
                        return next;
                      });
                      setApprovalByItem((prev) => {
                        const next = { ...prev };
                        delete next[p.item_id];
                        return next;
                      });
                      setImplError(null);
                      setOutreachError(null);
                    } else if (out && out.status !== "ok") {
                      setOutreachByItem((prev) => {
                        const next = { ...prev };
                        delete next[p.item_id];
                        return next;
                      });
                      setApprovalByItem((prev) => {
                        const next = { ...prev };
                        delete next[p.item_id];
                        return next;
                      });
                      setOutreachError(null);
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
          subtitle={
            selected
              ? currentOutreach?.status === "ok"
                ? "Email draft · Generated"
                : outreachLoading
                  ? "Generating outreach…"
                  : currentOutreach
                    ? `Generator unavailable ${statusLabel(currentOutreach.status)}`
                    : currentImpl?.status === "ok"
                      ? "Queued — generates after Implementation.md"
                      : "Email draft"
              : "Email draft"
          }
          body={currentOutreach?.status === "ok" ? currentOutreach.markdown : null}
          loading={outreachLoading}
          error={
            outreachError ||
            (currentOutreach && currentOutreach.status !== "ok"
              ? `Generator unavailable ${statusLabel(currentOutreach.status)} — click this prospect's card again to retry.`
              : null)
          }
          emptyState={
            !selected
              ? "Pick a prospect above. The Outreach.mds email draft generates automatically once the Implementation.md brief is ready."
              : !currentImpl || currentImpl.status !== "ok"
                ? "Waiting for Implementation.md to complete — Outreach.mds is grounded in that brief."
                : undefined
          }
        />
      </div>

      {/* Approval gate (RE-3) — checkbox + send button. Send fires
          a UI state change AND an audit POST. NO email is sent. */}
      <div className="bg-stadium-panel border border-stadium-border rounded-xl p-4">
        <div className="flex items-center justify-between mb-2">
          <div className="text-[10px] font-display tracking-widest text-stadium-muted">
            APPROVAL GATE
          </div>
          {selected && (
            <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
              {selected.account_name || selected.headline.slice(0, 50)}
            </div>
          )}
        </div>
        <div
          className={`flex items-center gap-3 mb-3 ${
            !selectedId || currentOutreach?.status !== "ok" ? "opacity-50 cursor-not-allowed" : ""
          }`}
        >
          <input
            type="checkbox"
            id="approval-gate-checkbox"
            checked={approvalChecked}
            disabled={!selectedId || currentOutreach?.status !== "ok" || approved}
            onChange={(e) => {
              if (!selectedId) return;
              setApproval(selectedId, { checked: e.target.checked });
            }}
            className="w-4 h-4 accent-accent-blue"
          />
          <label
            htmlFor="approval-gate-checkbox"
            className="text-xs text-stadium-text/80 select-none"
          >
            I confirm every claim in this outreach is grounded in Strategy.md
          </label>
        </div>
        {approved ? (
          <span className="inline-flex items-center px-3 py-2 rounded-lg text-xs uppercase tracking-widest font-display border bg-emerald-500/10 text-emerald-300 border-emerald-500/40">
            ✓ Approved (demo)
          </span>
        ) : (
          <button
            type="button"
            disabled={!sendEnabled}
            onClick={onSendClick}
            className={`text-xs uppercase tracking-widest font-display px-4 py-2 rounded-lg border transition-colors ${
              sendEnabled
                ? "bg-accent-blue text-stadium-bg border-accent-blue hover:bg-cyan-400 shadow-[0_0_12px_rgba(0,180,216,0.4)]"
                : "bg-stadium-bg border-stadium-border text-stadium-muted opacity-50 cursor-not-allowed"
            }`}
          >
            {approvalSubmitting ? "Sending…" : sendEnabled ? "Send" : "Send (locked)"}
          </button>
        )}
        <div className="text-[10px] uppercase tracking-wider text-stadium-muted mt-3 italic">
          No actual email is sent in this prototype.
        </div>
      </div>
    </div>
  );
}
