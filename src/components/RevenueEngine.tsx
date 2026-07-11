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
import type {
  CommsHistorySummary,
  OversightFlag,
  OversightFlagSummary,
  PersonaId,
} from "@/types";
import type { WarmPath, WarmPathSummary } from "@/lib/warm-paths";

interface Prospect {
  item_id: string;
  headline: string;
  ai_summary: string | null;
  published_at: string;
  source_name: string | null;
  account_id: string | null;
  account_name: string | null;
  lane?: "investment" | "universe" | "venue";
  universe_tier?: 1 | 2 | 3 | null;
  basis?: string | null;
}

type ProspectLane = "investment" | "universe" | "hot_leads" | "venue";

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

interface WarmPathsResponse extends WarmPathSummary {
  include_pending: boolean;
  can_include_pending: boolean;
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
    : "Investment signal";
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
        {prospect.universe_tier && (
          <span className="text-[10px] uppercase tracking-wider text-accent-gold font-mono">
            Tier {prospect.universe_tier}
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
      {prospect.basis && (
        <p className="text-[10px] text-stadium-muted mt-2 leading-relaxed">{prospect.basis}</p>
      )}
    </button>
  );
}

function formatWarmDate(iso: string | null): string {
  if (!iso) return "source date unknown";
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function WarmPathsPanel({
  summary,
  loading,
  error,
  includePending,
  onTogglePending,
}: {
  summary: WarmPathsResponse | null;
  loading: boolean;
  error: string | null;
  includePending: boolean;
  onTogglePending: (next: boolean) => void;
}) {
  const paths = summary?.paths ?? [];
  const canIncludePending = !!summary?.can_include_pending;
  const pendingCount = summary?.pending_candidate_count ?? 0;
  if (!loading && !error && paths.length === 0 && pendingCount === 0) return null;

  return (
    <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5">
      <div className="flex items-start justify-between gap-3 mb-3 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
          <h2 className="font-display text-xl tracking-widest text-white">
            WARM PATHS TO THIS PROSPECT
          </h2>
        </div>
        {canIncludePending && (
          <label className="inline-flex items-center gap-2 text-[10px] uppercase tracking-widest text-stadium-muted">
            <input
              type="checkbox"
              checked={includePending}
              onChange={(e) => onTogglePending(e.target.checked)}
              className="accent-cyan-400"
            />
            Include pending
          </label>
        )}
      </div>
      {loading && <div className="text-stadium-muted text-xs italic">Loading warm paths...</div>}
      {error && <div className="text-red-300 text-xs italic">{error}</div>}
      {!loading && !error && paths.length === 0 && (
        <div className="text-stadium-muted text-xs italic">
          No reviewed paths yet{pendingCount > 0 ? `; ${pendingCount} pending candidate${pendingCount === 1 ? "" : "s"} available for review.` : "."}
        </div>
      )}
      {!loading && !error && paths.length > 0 && (
        <div className="space-y-3">
          {paths.map((path: WarmPath, idx) => (
            <div
              key={path.id}
              className="rounded-lg border border-stadium-border bg-stadium-bg/40 p-3"
            >
              <div className="flex items-center justify-between gap-3 mb-2">
                <div className="text-xs font-semibold text-white">
                  {idx + 1}.{" "}
                  {path.elements
                    .map((element) => `${element.person.name} -> ${element.target_label}`)
                    .join(" -> ")}
                </div>
                <span
                  className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded border ${
                    path.status === "reviewed"
                      ? "border-emerald-400/40 text-emerald-200 bg-emerald-500/10"
                      : "border-yellow-400/40 text-yellow-200 bg-yellow-500/10"
                  }`}
                >
                  {path.status}
                </span>
              </div>
              <div className="space-y-2">
                {path.elements.map((element, elementIdx) => (
                  <div key={`${path.id}:${elementIdx}`} className="text-xs text-stadium-text/75">
                    <div className="flex flex-wrap gap-x-2 gap-y-1">
                      <span className="text-stadium-text">
                        {element.person.name}
                        {element.person.title ? `, ${element.person.title}` : ""}
                      </span>
                      <span className="text-stadium-muted">
                        {element.relationship_kind ?? "relationship"} to {element.target_label}
                      </span>
                      <span className="text-stadium-muted">
                        {element.relationship_strength ?? element.confidence_band ?? "pending"}
                      </span>
                    </div>
                    {element.evidence && (
                      <div className="mt-1 text-stadium-text/70">Evidence: {element.evidence}</div>
                    )}
                    <div className="mt-1 text-stadium-muted break-words">
                      Source: {element.source_label ?? "source"}{" "}
                      {element.source_url ? `(${element.source_url})` : ""}
                      {" - "}
                      {formatWarmDate(element.source_accessed_at)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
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

function formatPersonaLabel(name: string | null, id: PersonaId): string {
  if (name && name.trim()) return name.trim();
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

function statusLabel(s: GenStatus): string {
  switch (s) {
    case "timeout": return "Took too long";
    case "parse_error": return "Couldn't generate";
    case "validation_error": return "Couldn't generate";
    case "ineligible": return "Not eligible";
    case "not_found": return "Not found";
    case "error": return "Couldn't generate";
    default: return "";
  }
}

export default function RevenueEngine() {
  const [prospectsByLane, setProspectsByLane] = useState<Record<ProspectLane, Prospect[]>>({
    investment: [], universe: [], hot_leads: [], venue: [],
  });
  const [activeLane, setActiveLane] = useState<ProspectLane>("investment");
  const [prospectsLoading, setProspectsLoading] = useState(true);
  const [prospectsError, setProspectsError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const prospects = prospectsByLane[activeLane];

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

  // CH-2: per-item Comms History summary cache. The refresh nonce per
  // item_id forces a refetch after a successful approval (post-Send the
  // panel needs to reflect the row that was just persisted). Approval
  // bumps the nonce; the fetch effect re-runs because the dep tuple
  // (selectedId, nonce) changed.
  const [commsByItem, setCommsByItem] = useState<Record<string, CommsHistorySummary>>({});
  const commsInFlightRef = useRef<Set<string>>(new Set());
  // Codex CH-2 punch list: track the latest nonce per item_id so a
  // stale response from an older fetch can't overwrite a newer one.
  // The in-flight set alone only prevents duplicate concurrent fetches
  // for the same key — it doesn't protect against late resolves.
  const latestCommsNonceRef = useRef<Record<string, number>>({});
  const [commsRefreshNonce, setCommsRefreshNonce] = useState<Record<string, number>>({});
  const [commsLoadingFor, setCommsLoadingFor] = useState<string | null>(null);
  const [commsError, setCommsError] = useState<string | null>(null);
  // Per-item UI: whether the "View full history" accordion list is
  // expanded, and which individual entries are open. Multiple entries
  // may be open simultaneously per spec.
  const [commsListOpenFor, setCommsListOpenFor] = useState<Record<string, boolean>>({});
  const [commsEntryOpen, setCommsEntryOpen] = useState<Record<string, boolean>>({});

  // SO-2: per-item Oversight Flag summary cache. Same nonce + stale-
  // response guard pattern as comms history (CH-2). Bumped after the
  // Outreach POST returns so the panel reflects flags from the just-
  // finished generation. Per spec §4 the panel only renders open
  // flags; the route defaults to status=open so summary.entries are
  // already filtered.
  const [oversightByItem, setOversightByItem] = useState<Record<string, OversightFlagSummary>>({});
  const oversightInFlightRef = useRef<Set<string>>(new Set());
  const latestOversightNonceRef = useRef<Record<string, number>>({});
  const [oversightRefreshNonce, setOversightRefreshNonce] = useState<Record<string, number>>({});
  const [oversightLoadingFor, setOversightLoadingFor] = useState<string | null>(null);
  const [oversightError, setOversightError] = useState<string | null>(null);

  const [warmByAccount, setWarmByAccount] = useState<Record<string, WarmPathsResponse>>({});
  const [warmIncludePending, setWarmIncludePending] = useState(false);
  const [warmLoadingFor, setWarmLoadingFor] = useState<string | null>(null);
  const [warmError, setWarmError] = useState<string | null>(null);

  // SO-3a flag-resolution UI state, keyed per flag.id:
  //   - resolveActionFor: which action's reason input is currently
  //     visible for that flag (null = no input shown).
  //   - resolveReasonFor: the in-progress reason text for that flag.
  //   - resolveSubmittingFor: true while the POST is in flight.
  //   - resolveErrorFor: error message to display inline on that flag.
  const [resolveActionFor, setResolveActionFor] = useState<Record<string, "acknowledge" | "escalate" | null>>({});
  const [resolveReasonFor, setResolveReasonFor] = useState<Record<string, string>>({});
  const [resolveSubmittingFor, setResolveSubmittingFor] = useState<Record<string, boolean>>({});
  const [resolveErrorFor, setResolveErrorFor] = useState<Record<string, string | null>>({});

  // SO-3b regenerate UI state. Per-flag submitting/error so multiple
  // flags can be in different stages. cascadeMessageFor surfaces a
  // short inline status when an Implementation regen forces an
  // Outreach re-fire — Codex SO-3b non-blocking suggestion to make
  // the cascade visible.
  const [regenerateSubmittingFor, setRegenerateSubmittingFor] = useState<Record<string, boolean>>({});
  const [regenerateErrorFor, setRegenerateErrorFor] = useState<Record<string, string | null>>({});
  const [cascadeMessage, setCascadeMessage] = useState<string | null>(null);

  useEffect(() => {
    setProspectsLoading(true);
    fetch("/api/revenue-engine/prospects")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j;
      })
      .then((j) => {
        setProspectsByLane({
          investment: j.lanes?.investment || j.prospects || [],
          universe: j.lanes?.universe || [],
          hot_leads: j.lanes?.hot_leads || [],
          venue: j.lanes?.venue || [],
        });
        setProspectsError(null);
      })
      .catch((e) => setProspectsError(e instanceof Error ? e.message : String(e)))
      .finally(() => setProspectsLoading(false));
  }, []);

  useEffect(() => {
    setWarmIncludePending(false);
    setWarmError(null);
  }, [selectedId]);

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
        // SO-2: Pass 2 ran server-side as part of the Outreach POST.
        // Drop the cached oversight summary for this item and bump
        // its refresh nonce so the panel picks up any flags that
        // were just persisted. Same pattern as the post-approval
        // comms-history refetch in onSendClick (CH-2).
        setOversightByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setOversightRefreshNonce((prev) => ({
          ...prev,
          [itemId]: (prev[itemId] ?? 0) + 1,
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

  // CH-2: fetch the Comms History summary whenever the selected
  // prospect changes OR its refresh nonce bumps (post-approval). Cached
  // per item_id+nonce so re-picking the same prospect doesn't refetch
  // on every render. Errors are non-fatal — the panel just hides.
  //
  // Codex CH-2 punch list: stale-response guard via latestCommsNonceRef.
  // The in-flight Set prevents duplicate concurrent fetches for the
  // same (itemId, nonce) pair, but does NOT prevent an older fetch from
  // resolving AFTER a newer one and overwriting the cache. Concretely:
  // user selects → fetch A starts (nonce 0) → user approves → cache
  // dropped, nonce bumps to 1 → fetch B starts (nonce 1) → fetch B
  // returns first → fetch A returns late, overwrites with stale rows.
  // Solution: each fetch captures its nonce at start; on resolve we
  // compare against the latest nonce for that item and discard if
  // different.
  useEffect(() => {
    if (!selectedId) return;
    const nonce = commsRefreshNonce[selectedId] ?? 0;
    const cacheKey = `${selectedId}::${nonce}`;
    // Mark this nonce as the latest for this item BEFORE the in-flight
    // early-return so concurrent newer effects update the latest pointer
    // even if they short-circuit.
    latestCommsNonceRef.current[selectedId] = nonce;
    if (commsInFlightRef.current.has(cacheKey)) return;
    if (commsByItem[selectedId]) return;

    const itemId = selectedId;
    commsInFlightRef.current.add(cacheKey);
    setCommsLoadingFor(itemId);
    setCommsError(null);

    fetch(`/api/revenue-engine/comms-history?item_id=${encodeURIComponent(itemId)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j as CommsHistorySummary;
      })
      .then((j) => {
        if ((latestCommsNonceRef.current[itemId] ?? 0) !== nonce) return;
        setCommsByItem((prev) => ({ ...prev, [itemId]: j }));
      })
      .catch((e) => {
        if ((latestCommsNonceRef.current[itemId] ?? 0) !== nonce) return;
        const msg = e instanceof Error ? e.message : String(e);
        setCommsError(msg);
      })
      .finally(() => {
        commsInFlightRef.current.delete(cacheKey);
        if ((latestCommsNonceRef.current[itemId] ?? 0) === nonce) {
          setCommsLoadingFor((cur) => (cur === itemId ? null : cur));
        }
      });
  }, [selectedId, commsRefreshNonce, commsByItem]);

  // SO-2: fetch oversight flags whenever the selected prospect
  // changes OR its refresh nonce bumps. Same stale-response guard
  // shape as the comms history fetch — Codex CH-2 tightener applied
  // here too so a slow first fetch can't overwrite a fresher second
  // one. Errors are non-fatal — the panel just hides on error.
  useEffect(() => {
    if (!selectedId) return;
    const nonce = oversightRefreshNonce[selectedId] ?? 0;
    const cacheKey = `${selectedId}::${nonce}`;
    latestOversightNonceRef.current[selectedId] = nonce;
    if (oversightInFlightRef.current.has(cacheKey)) return;
    if (oversightByItem[selectedId]) return;

    const itemId = selectedId;
    oversightInFlightRef.current.add(cacheKey);
    setOversightLoadingFor(itemId);
    setOversightError(null);

    fetch(`/api/revenue-engine/oversight-flags?item_id=${encodeURIComponent(itemId)}`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j as OversightFlagSummary;
      })
      .then((j) => {
        if ((latestOversightNonceRef.current[itemId] ?? 0) !== nonce) return;
        setOversightByItem((prev) => ({ ...prev, [itemId]: j }));
      })
      .catch((e) => {
        if ((latestOversightNonceRef.current[itemId] ?? 0) !== nonce) return;
        const msg = e instanceof Error ? e.message : String(e);
        setOversightError(msg);
      })
      .finally(() => {
        oversightInFlightRef.current.delete(cacheKey);
        if ((latestOversightNonceRef.current[itemId] ?? 0) === nonce) {
          setOversightLoadingFor((cur) => (cur === itemId ? null : cur));
        }
      });
  }, [selectedId, oversightRefreshNonce, oversightByItem]);

  useEffect(() => {
    if (!selectedId) return;
    const prospect = prospects.find((p) => p.item_id === selectedId);
    if (!prospect?.account_id) return;
    const accountId = prospect.account_id;
    const cacheKey = `${accountId}:${warmIncludePending ? "pending" : "reviewed"}`;
    if (warmByAccount[cacheKey]) return;

    setWarmLoadingFor(cacheKey);
    setWarmError(null);
    fetch(
      `/api/revenue-engine/warm-paths?account_id=${encodeURIComponent(accountId)}${
        warmIncludePending ? "&include_pending=1" : ""
      }`
    )
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        return j as WarmPathsResponse;
      })
      .then((j) => {
        setWarmByAccount((prev) => ({ ...prev, [cacheKey]: j }));
      })
      .catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        setWarmError(msg);
      })
      .finally(() => {
        setWarmLoadingFor((cur) => (cur === cacheKey ? null : cur));
      });
  }, [selectedId, prospects, warmIncludePending, warmByAccount]);

  const selected = prospects.find((p) => p.item_id === selectedId) ?? null;
  const warmCacheKey = selected?.account_id
    ? `${selected.account_id}:${warmIncludePending ? "pending" : "reviewed"}`
    : null;
  const currentWarm = warmCacheKey ? warmByAccount[warmCacheKey] ?? null : null;
  const warmLoading = !!warmCacheKey && warmLoadingFor === warmCacheKey;
  const currentImpl = selectedId ? implByItem[selectedId] : null;
  const currentOutreach = selectedId ? outreachByItem[selectedId] : null;
  const currentComms = selectedId ? commsByItem[selectedId] : null;
  const currentOversight = selectedId ? oversightByItem[selectedId] : null;
  const commsLoading = commsLoadingFor !== null && commsLoadingFor === selectedId;
  const oversightLoading = oversightLoadingFor !== null && oversightLoadingFor === selectedId;
  const commsListOpen = selectedId ? !!commsListOpenFor[selectedId] : false;
  const implLoading = implLoadingFor !== null && implLoadingFor === selectedId;
  const outreachLoading = outreachLoadingFor !== null && outreachLoadingFor === selectedId;
  const currentApproval = selectedId ? approvalByItem[selectedId] : undefined;
  const approvalChecked = currentApproval?.checked ?? false;
  const approved = currentApproval?.approved ?? false;
  // SO-3a: Send locks until every High oversight flag is resolved.
  // Server-side block in /api/revenue-engine/approval is the source
  // of truth; the UI lock here is defense in depth + prevents the
  // user from clicking Send while we know there are open High flags.
  // We also lock while oversight is loading so the user can't click
  // before the panel populates (the server block would catch it,
  // but the UX is smoother this way).
  const highFlagsOpen = currentOversight?.high_count ?? 0;
  const oversightUnresolvedHigh = highFlagsOpen > 0;
  const oversightStillLoading = !!selectedId && !currentOversight && oversightLoading;
  const sendEnabled =
    !!selectedId &&
    currentOutreach?.status === "ok" &&
    approvalChecked &&
    !approved &&
    !approvalSubmitting &&
    !oversightUnresolvedHigh &&
    !oversightStillLoading;

  const setApproval = (
    itemId: string,
    patch: Partial<{ checked: boolean; approved: boolean }>
  ) => {
    setApprovalByItem((prev) => {
      const existing = prev[itemId] ?? { checked: false, approved: false };
      return { ...prev, [itemId]: { ...existing, ...patch } };
    });
  };

  // SO-3a: resolve a flag (Acknowledge or Escalate). Drops the cached
  // oversight summary for the prospect and bumps the refresh nonce so
  // the SO-2 fetch effect re-runs and the panel reflects the new
  // status. The fetch effect's early-return on cached entries means
  // we MUST delete the cached entry — bumping nonce alone won't fire
  // a refetch (Codex SO-3a tightener — defense in depth must actually
  // refetch). On 409 (already resolved by another reviewer) we still
  // refetch because the panel's view is stale. On 400/500 we surface
  // the error inline on the flag row.
  const onResolveFlag = async (
    flag: OversightFlag,
    action: "acknowledge" | "escalate",
    reason: string
  ) => {
    if (!selectedId) return;
    const flagId = flag.id;
    const itemId = selectedId;
    setResolveSubmittingFor((prev) => ({ ...prev, [flagId]: true }));
    setResolveErrorFor((prev) => ({ ...prev, [flagId]: null }));

    try {
      const res = await fetch(
        `/api/revenue-engine/oversight-flags/${encodeURIComponent(flagId)}/resolve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action,
            ...(reason.trim().length > 0 ? { reason: reason.trim() } : {}),
          }),
        }
      );
      const j = await res.json().catch(() => ({}));

      if (res.ok) {
        // Success — invalidate cache + bump nonce. Both are required:
        // dropping the entry is what makes the fetch effect refetch
        // (it short-circuits when oversightByItem[itemId] exists);
        // bumping the nonce is defense in depth so the
        // latestOversightNonceRef stale-response guard in the fetch
        // effect treats this as a fresh request.
        setOversightByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setOversightRefreshNonce((prev) => ({
          ...prev,
          [itemId]: (prev[itemId] ?? 0) + 1,
        }));
        // Clear local UI state for this flag.
        setResolveActionFor((prev) => ({ ...prev, [flagId]: null }));
        setResolveReasonFor((prev) => ({ ...prev, [flagId]: "" }));
        return;
      }

      if (res.status === 409) {
        // Another reviewer already resolved this flag. Refetch the
        // panel so the stale row drops out, and surface the conflict.
        setOversightByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setOversightRefreshNonce((prev) => ({
          ...prev,
          [itemId]: (prev[itemId] ?? 0) + 1,
        }));
        setResolveErrorFor((prev) => ({
          ...prev,
          [flagId]: "Already resolved by another reviewer.",
        }));
        return;
      }

      const msg = (j && typeof j === "object" && "error" in j && typeof (j as { error: unknown }).error === "string")
        ? (j as { error: string }).error
        : `HTTP ${res.status}`;
      setResolveErrorFor((prev) => ({ ...prev, [flagId]: msg }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setResolveErrorFor((prev) => ({ ...prev, [flagId]: msg }));
    } finally {
      setResolveSubmittingFor((prev) => ({ ...prev, [flagId]: false }));
    }
  };

  // SO-3b: regenerate the artifact a flag was raised against. Server
  // archives the original to regenerated_artifacts, re-runs the
  // generator, runs a fresh oversight pass, and marks the triggering
  // flag + open siblings as 'regenerated'.
  //
  // For Implementation regen: the new Implementation invalidates the
  // existing Outreach (RE-3a hash chain). We replace impl cache with
  // the new payload AND drop outreach + approval cache so the existing
  // Outreach effect re-fires automatically against the new
  // Implementation hash. cascadeMessage surfaces the chain-fire
  // visibly to the user.
  //
  // For Outreach regen: replace outreach cache + drop approval state.
  // Implementation cache stays (the Outreach was regenerated against
  // the same Implementation).
  //
  // In all cases: drop the oversight cache + bump nonce so the panel
  // refetches and shows new flags (or empty if the new artifact is
  // clean).
  const onRegenerateFlag = async (flag: OversightFlag) => {
    if (!selectedId) return;
    const flagId = flag.id;
    const itemId = selectedId;

    setRegenerateSubmittingFor((prev) => ({ ...prev, [flagId]: true }));
    setRegenerateErrorFor((prev) => ({ ...prev, [flagId]: null }));
    setCascadeMessage(null);

    // Build the body branch on source_artifact. Implementation only
    // needs markdown; Outreach also needs implementation_md +
    // expected_implementation_hash for the source-audit verification.
    interface RegenBody {
      markdown: string;
      implementation_md?: string;
      expected_implementation_hash?: string;
    }
    let body: RegenBody;
    if (flag.source_artifact === "implementation") {
      const implMd = currentImpl?.markdown;
      if (!implMd) {
        setRegenerateErrorFor((prev) => ({
          ...prev,
          [flagId]: "Implementation markdown not in cache — re-pick the prospect and try again.",
        }));
        setRegenerateSubmittingFor((prev) => ({ ...prev, [flagId]: false }));
        return;
      }
      body = { markdown: implMd };
    } else {
      const outMd = currentOutreach?.markdown;
      const implMd = currentImpl?.markdown;
      const implHash = currentImpl?.result_hash;
      if (!outMd || !implMd || !implHash) {
        setRegenerateErrorFor((prev) => ({
          ...prev,
          [flagId]: "Outreach context missing in cache — re-pick the prospect and try again.",
        }));
        setRegenerateSubmittingFor((prev) => ({ ...prev, [flagId]: false }));
        return;
      }
      body = {
        markdown: outMd,
        implementation_md: implMd,
        expected_implementation_hash: implHash,
      };
    }

    try {
      const res = await fetch(
        `/api/revenue-engine/oversight-flags/${encodeURIComponent(flagId)}/regenerate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      );
      const j = await res.json().catch(() => ({}));

      if (!res.ok) {
        const msg =
          (j && typeof j === "object" && "error" in j && typeof (j as { error: unknown }).error === "string")
            ? (j as { error: string }).error
            : `HTTP ${res.status}`;
        setRegenerateErrorFor((prev) => ({ ...prev, [flagId]: msg }));
        return;
      }

      // Success — apply cascade based on which artifact regenerated.
      const newArtifact = (j as { new_artifact: { source_artifact: "implementation" | "outreach"; markdown: string; status: GenStatus; duration_ms: number; result_hash: string; correlation_id: string; implementation_md_hash?: string } }).new_artifact;

      if (flag.source_artifact === "implementation") {
        // Replace impl cache with the regenerated payload.
        setImplByItem((prev) => ({
          ...prev,
          [itemId]: {
            item_id: itemId,
            markdown: newArtifact.markdown,
            status: newArtifact.status as ImplementationStatus,
            duration_ms: newArtifact.duration_ms,
            result_hash: newArtifact.result_hash,
          },
        }));
        // Cascade: drop outreach + approval so Outreach effect re-fires.
        setOutreachByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setApprovalByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setCascadeMessage("Implementation regenerated — Outreach is regenerating against the new brief.");
      } else {
        // Outreach regen: replace outreach cache + drop approval.
        setOutreachByItem((prev) => ({
          ...prev,
          [itemId]: {
            item_id: itemId,
            markdown: newArtifact.markdown,
            status: newArtifact.status as OutreachStatus,
            duration_ms: newArtifact.duration_ms,
            implementation_md_hash: newArtifact.implementation_md_hash,
            result_hash: newArtifact.result_hash,
          },
        }));
        setApprovalByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setCascadeMessage("Outreach regenerated against the same brief. Approval state cleared.");
      }

      // In every case: drop the oversight cache + bump nonce so the
      // panel refetches and shows the new (or empty) flag set from
      // the regen's oversight pass.
      setOversightByItem((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
      setOversightRefreshNonce((prev) => ({
        ...prev,
        [itemId]: (prev[itemId] ?? 0) + 1,
      }));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setRegenerateErrorFor((prev) => ({ ...prev, [flagId]: msg }));
    } finally {
      setRegenerateSubmittingFor((prev) => ({ ...prev, [flagId]: false }));
    }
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
        // SO-3a: prefer the server's `message` over `error` when both
        // are present. The High-flag block returns
        // { error: "approval blocked", message: "N High oversight flags must…" }
        // — `message` is the human-readable copy worth surfacing.
        const msg = j?.message || j?.error || `HTTP ${res.status}`;
        console.warn("[revenue-engine] approval POST failed:", msg);
        // Revert the optimistic flip and surface the error.
        setApproval(selectedId, { approved: false });
        setOutreachError(`Approval failed — ${msg}. Re-click Send to retry.`);
      } else {
        // CH-2: approval succeeded, the just-persisted comms_history row
        // belongs in the panel. Drop the cached summary for this item
        // and bump its refresh nonce so the fetch effect re-runs.
        const itemId = selectedId;
        setCommsByItem((prev) => {
          const next = { ...prev };
          delete next[itemId];
          return next;
        });
        setCommsRefreshNonce((prev) => ({ ...prev, [itemId]: (prev[itemId] ?? 0) + 1 }));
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
        <div className="flex items-start justify-between gap-3 flex-wrap mb-1">
          <h1 className="font-display text-3xl tracking-wide text-white">REVENUE ENGINE</h1>
          {/* SD-2: link to the admin surface where the Strategy Dev
              Agent runs. The /strategy-admin page is server-gated;
              non-admins see a forbidden view. UI gating here is
              cosmetic — server enforcement is authoritative. */}
          <a
            href="/strategy-admin"
            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60 transition-colors"
          >
            Strategy admin →
          </a>
        </div>
        <p className="text-sm text-stadium-text/70">
          Pick a prospect from the live signal stream. We&apos;ll build a tailored brief
          grounded in our strategic positioning, then draft an outreach email you can review
          and send.
        </p>
      </div>

      {/* Prospect picker */}
      <div>
        <div className="flex items-center gap-3 mb-3">
          <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
          <h2 className="font-display text-xl tracking-widest text-white">PICK A PROSPECT</h2>
          {!prospectsLoading && !prospectsError && (
            <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
              {prospects.length} {prospects.length === 1 ? "candidate" : "candidates"}
            </span>
          )}
        </div>
        {!prospectsLoading && !prospectsError && (
          <div className="flex flex-wrap gap-2 mb-3" role="tablist" aria-label="Prospect lanes">
            {([
              ["investment", "Investment signals"],
              ["universe", "Target universe"],
              ["hot_leads", "Hot leads"],
              ["venue", "Venue opportunities"],
            ] as Array<[ProspectLane, string]>).map(([lane, label]) => (
              <button
                key={lane}
                type="button"
                role="tab"
                aria-selected={activeLane === lane}
                onClick={() => { setActiveLane(lane); setSelectedId(null); }}
                className={`px-3 py-1.5 rounded-lg border text-[10px] uppercase tracking-wider transition-colors ${
                  activeLane === lane
                    ? "border-accent-blue bg-accent-blue/10 text-cyan-200"
                    : "border-stadium-border text-stadium-muted hover:border-accent-blue/40"
                }`}
              >
                {label} ({prospectsByLane[lane].length})
              </button>
            ))}
          </div>
        )}
        {prospectsLoading && (
          <div className="text-stadium-muted text-xs italic">Loading candidates…</div>
        )}
        {prospectsError && (
          <div className="text-red-300 text-xs italic">Could not load prospects: {prospectsError}</div>
        )}
        {!prospectsLoading && !prospectsError && prospects.length === 0 && activeLane === "hot_leads" && (
          <div className="text-stadium-muted text-xs italic">pending buy-signals document</div>
        )}
        {!prospectsLoading && !prospectsError && prospects.length === 0 && activeLane === "venue" && (
          <div className="text-stadium-muted text-xs italic">
            No reviewed venue opportunities currently have both a source signal and target-universe account.
          </div>
        )}
        {!prospectsLoading && !prospectsError && prospects.length === 0 && activeLane === "universe" && (
          <div className="text-stadium-muted text-xs italic">
            No target-universe accounts currently have a linked source signal.
          </div>
        )}
        {!prospectsLoading && !prospectsError && prospects.length === 0 && activeLane === "investment" && (
          <div className="text-stadium-muted text-xs italic">
            No sports-tech investment signals yet. Check back later — new candidates appear
            as the signal stream picks up activity.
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

      {selected?.account_id && (
        <WarmPathsPanel
          summary={currentWarm}
          loading={warmLoading}
          error={warmError}
          includePending={warmIncludePending}
          onTogglePending={setWarmIncludePending}
        />
      )}

      {/* CH-2: Previous outreach to this prospect.
          Renders only when the selected prospect has at least one
          comms_history row. Per spec the panel sits between the
          prospect picker and the three-pane row so it grounds every
          downstream pane (Strategy/Implementation/Outreach) in what was
          already said. The accordion lets each entry expand to its full
          markdown independently; multiple may be open at once. */}
      {selected && commsLoading && !currentComms && (
        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-4 text-stadium-muted text-xs italic">
          Loading prior outreach…
        </div>
      )}
      {selected && currentComms && currentComms.total_count > 0 && (
        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5">
          <div className="flex items-center gap-3 mb-2 flex-wrap">
            <div className="w-1 h-6 bg-accent-gold rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">
              PREVIOUS OUTREACH TO {selected.account_name ? selected.account_name.toUpperCase() : "THIS SIGNAL"}
            </h2>
          </div>
          {currentComms.most_recent ? (
            <p className="text-xs text-stadium-text/80 leading-relaxed mb-3">
              <span className="font-semibold text-white">
                {currentComms.total_count} prior {currentComms.total_count === 1 ? "touch" : "touches"}.
              </span>{" "}
              Most recent: {formatShortDate(currentComms.most_recent.created_at)}, by{" "}
              {formatPersonaLabel(currentComms.most_recent.persona_name, currentComms.most_recent.persona_id)}.
              {currentComms.most_recent.angle_summary && (
                <>
                  {" "}
                  Angle: <span className="italic text-stadium-text/70">&ldquo;{currentComms.most_recent.angle_summary}&rdquo;</span>
                </>
              )}
            </p>
          ) : (
            <p className="text-xs text-stadium-muted italic mb-3">
              {currentComms.total_count} prior {currentComms.total_count === 1 ? "touch" : "touches"}.
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              if (!selectedId) return;
              setCommsListOpenFor((prev) => ({ ...prev, [selectedId]: !prev[selectedId] }));
            }}
            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-gold/40 text-accent-gold hover:bg-accent-gold/10 transition-colors"
          >
            {commsListOpen ? "Hide full history" : "View full history"}
          </button>

          {commsListOpen && (
            <div className="mt-4 space-y-2">
              {currentComms.entries.map((entry) => {
                const open = !!commsEntryOpen[entry.id];
                return (
                  <div
                    key={entry.id}
                    className="bg-stadium-bg/40 border border-stadium-border rounded-lg overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setCommsEntryOpen((prev) => ({ ...prev, [entry.id]: !prev[entry.id] }))
                      }
                      className="w-full flex items-center justify-between gap-3 p-3 text-left hover:bg-stadium-panelHover/40 transition-colors"
                    >
                      <div className="flex flex-col min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                            {formatShortDate(entry.created_at)}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider text-stadium-muted">
                            · {formatPersonaLabel(entry.persona_name, entry.persona_id)}
                          </span>
                        </div>
                        <span className="text-sm font-semibold text-white truncate mt-0.5">
                          {entry.subject || "(no subject)"}
                        </span>
                        {entry.angle_summary && (
                          <span className="text-xs text-stadium-text/70 italic truncate">
                            {entry.angle_summary}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-display tracking-widest text-stadium-muted shrink-0">
                        {open ? "−" : "+"}
                      </span>
                    </button>
                    {open && (
                      <div className="px-4 pb-4 pt-1 border-t border-stadium-border markdown-body text-sm text-stadium-text/90">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>
                          {entry.outreach_markdown}
                        </ReactMarkdown>
                      </div>
                    )}
                  </div>
                );
              })}
              {currentComms.total_count > currentComms.entries.length && (
                <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono italic pt-1">
                  Showing most recent {currentComms.entries.length} of {currentComms.total_count}.
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {selected && commsError && !currentComms && (
        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-4 text-red-300 text-xs italic">
          Could not load prior outreach: {commsError}
        </div>
      )}

      {/* Two panes — Implementation + Outreach. Server-side generation
          still grounds in Strategy.md, but the strategy document itself
          is intentionally not rendered for end users. */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <MarkdownPane
          title="IMPLEMENTATION"
          subtitle={
            selected
              ? currentImpl?.status === "ok"
                ? `Generated · ${currentImpl.duration_ms ? Math.round(currentImpl.duration_ms / 100) / 10 + "s" : "ok"}`
                : implLoading
                  ? "Generating brief…"
                  : currentImpl
                    ? statusLabel(currentImpl.status)
                    : "Per-prospect brief"
              : "Per-prospect brief"
          }
          body={currentImpl?.status === "ok" ? currentImpl.markdown : null}
          loading={implLoading}
          error={
            implError ||
            (currentImpl && currentImpl.status !== "ok"
              ? `${statusLabel(currentImpl.status)} — click this prospect's card again to retry.`
              : null)
          }
          emptyState={
            !selected
              ? "Pick a prospect above to generate a tailored brief grounded in our strategic positioning."
              : undefined
          }
        />
        <MarkdownPane
          title="OUTREACH"
          subtitle={
            selected
              ? currentOutreach?.status === "ok"
                ? "Email draft · Generated"
                : outreachLoading
                  ? "Generating outreach…"
                  : currentOutreach
                    ? statusLabel(currentOutreach.status)
                    : currentImpl?.status === "ok"
                      ? "Queued — generates after the brief"
                      : "Email draft"
              : "Email draft"
          }
          body={currentOutreach?.status === "ok" ? currentOutreach.markdown : null}
          loading={outreachLoading}
          error={
            outreachError ||
            (currentOutreach && currentOutreach.status !== "ok"
              ? `${statusLabel(currentOutreach.status)} — click this prospect's card again to retry.`
              : null)
          }
          emptyState={
            !selected
              ? "Pick a prospect above. The email draft generates automatically once the brief is ready."
              : !currentImpl || currentImpl.status !== "ok"
                ? "Waiting for the brief to complete — the email is grounded in it."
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
            I confirm every claim in this outreach is grounded in our strategic positioning
          </label>
        </div>
        {approved ? (
          <span className="inline-flex items-center px-3 py-2 rounded-lg text-xs uppercase tracking-widest font-display border bg-emerald-500/10 text-emerald-300 border-emerald-500/40">
            ✓ Approved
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
            {approvalSubmitting
              ? "Sending…"
              : sendEnabled
                ? "Send"
                : oversightUnresolvedHigh
                  ? `Send (resolve ${highFlagsOpen} High flag${highFlagsOpen === 1 ? "" : "s"} first)`
                  : "Send (locked)"}
          </button>
        )}
        <div className="text-[10px] uppercase tracking-wider text-stadium-muted mt-3 italic">
          No email is sent. Approval saves the draft to your team&apos;s outreach history.
        </div>
      </div>

      {selected && cascadeMessage && (
        <div className="px-3 py-2 rounded-lg border border-accent-blue/40 bg-accent-blue/10 text-xs text-accent-blue">
          {cascadeMessage}
        </div>
      )}

      {/* SO-2: Oversight flag panel. The pane only renders when there
          are open flags; resolved flags slide out of this view. */}
      {selected && oversightLoading && !currentOversight && (
        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-4 text-stadium-muted text-xs italic">
          Checking for oversight flags…
        </div>
      )}
      {selected && currentOversight && currentOversight.total_count > 0 && (
        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5">
          <div className="flex items-center gap-3 mb-3 flex-wrap">
            <div className="w-1 h-6 bg-red-500 rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">
              OVERSIGHT FLAGS ({currentOversight.total_count} OPEN)
            </h2>
            <div className="flex items-center gap-2 ml-2">
              {currentOversight.high_count > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-red-500/10 text-red-300 border-red-500/40">
                  {currentOversight.high_count} HIGH
                </span>
              )}
              {currentOversight.medium_count > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-amber-500/10 text-amber-300 border-amber-500/40">
                  {currentOversight.medium_count} MEDIUM
                </span>
              )}
              {currentOversight.low_count > 0 && (
                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-yellow-500/10 text-yellow-200 border-yellow-500/40">
                  {currentOversight.low_count} LOW
                </span>
              )}
            </div>
          </div>
          <div className="space-y-3">
            {currentOversight.entries.map((flag: OversightFlag) => {
              const sevColor =
                flag.severity === "high"
                  ? "bg-red-500/10 text-red-300 border-red-500/40"
                  : flag.severity === "medium"
                    ? "bg-amber-500/10 text-amber-300 border-amber-500/40"
                    : "bg-yellow-500/10 text-yellow-200 border-yellow-500/40";
              const artifactLabel =
                flag.source_artifact === "implementation" ? "Implementation" : "Outreach";
              return (
                <div
                  key={flag.id}
                  className="bg-stadium-bg/40 border border-stadium-border rounded-lg p-4"
                >
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${sevColor}`}
                    >
                      {flag.severity.toUpperCase()}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                      {artifactLabel}
                    </span>
                    <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                      · {formatShortDate(flag.created_at)}
                    </span>
                  </div>
                  <div className="text-sm text-white italic mb-2">
                    &ldquo;{flag.quoted_claim}&rdquo;
                  </div>
                  <div className="text-xs text-stadium-text/80 mb-1">
                    <span className="text-stadium-muted">Should have grounded against:</span>{" "}
                    {flag.source_grounded_against}
                  </div>
                  <div className="text-xs text-stadium-text/70 mb-3">
                    {flag.explanation}
                  </div>
                  {(() => {
                    const activeAction = resolveActionFor[flag.id] ?? null;
                    const submitting = !!resolveSubmittingFor[flag.id];
                    const errorMsg = resolveErrorFor[flag.id] ?? null;
                    const reasonValue = resolveReasonFor[flag.id] ?? "";
                    const reasonRequired = activeAction === "acknowledge";
                    const canSubmit =
                      !!activeAction &&
                      !submitting &&
                      (!reasonRequired || reasonValue.trim().length > 0);
                    return (
                      <>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            disabled={submitting || activeAction === "acknowledge"}
                            onClick={() => {
                              setResolveActionFor((prev) => ({ ...prev, [flag.id]: "acknowledge" }));
                              setResolveErrorFor((prev) => ({ ...prev, [flag.id]: null }));
                            }}
                            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Acknowledge
                          </button>
                          <button
                            type="button"
                            disabled={submitting || activeAction === "escalate"}
                            onClick={() => {
                              setResolveActionFor((prev) => ({ ...prev, [flag.id]: "escalate" }));
                              setResolveErrorFor((prev) => ({ ...prev, [flag.id]: null }));
                            }}
                            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Escalate
                          </button>
                          <button
                            type="button"
                            disabled={
                              submitting ||
                              !!regenerateSubmittingFor[flag.id] ||
                              activeAction !== null
                            }
                            onClick={() => onRegenerateFlag(flag)}
                            title={
                              flag.source_artifact === "implementation"
                                ? "Regenerate Implementation — Outreach will regenerate against the new brief"
                                : "Regenerate Outreach — same brief, new draft"
                            }
                            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {regenerateSubmittingFor[flag.id] ? "Regenerating…" : "Regenerate"}
                          </button>
                          {activeAction && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => {
                                setResolveActionFor((prev) => ({ ...prev, [flag.id]: null }));
                                setResolveReasonFor((prev) => ({ ...prev, [flag.id]: "" }));
                                setResolveErrorFor((prev) => ({ ...prev, [flag.id]: null }));
                              }}
                              className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/40 transition-colors disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          )}
                        </div>

                        {activeAction && (
                          <div className="mt-3 space-y-2">
                            <label className="block text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                              {reasonRequired
                                ? "Reason (required) — why are you accepting this flag?"
                                : "Reason (optional) — add context for the next reviewer"}
                            </label>
                            <textarea
                              value={reasonValue}
                              disabled={submitting}
                              onChange={(e) =>
                                setResolveReasonFor((prev) => ({ ...prev, [flag.id]: e.target.value }))
                              }
                              maxLength={1000}
                              rows={3}
                              className="w-full bg-stadium-bg/60 border border-stadium-border rounded-lg p-2 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60"
                              placeholder={
                                reasonRequired
                                  ? "Required."
                                  : "Optional — add context for the reviewer."
                              }
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!canSubmit}
                                onClick={() => onResolveFlag(flag, activeAction, reasonValue)}
                                className={`text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border transition-colors ${
                                  canSubmit
                                    ? "bg-accent-blue text-stadium-bg border-accent-blue hover:bg-cyan-400"
                                    : "bg-stadium-bg border-stadium-border text-stadium-muted opacity-50 cursor-not-allowed"
                                }`}
                              >
                                {submitting ? "Saving…" : `Confirm ${activeAction}`}
                              </button>
                              <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                                {reasonValue.length}/1000
                              </span>
                            </div>
                          </div>
                        )}

                        {errorMsg && (
                          <div className="mt-2 text-xs text-red-300 italic">
                            {errorMsg}
                          </div>
                        )}

                        {regenerateErrorFor[flag.id] && (
                          <div className="mt-2 text-xs text-red-300 italic">
                            Regenerate failed — {regenerateErrorFor[flag.id]}
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              );
            })}
            {currentOversight.total_count > currentOversight.entries.length && (
              <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono italic pt-1">
                Showing most recent {currentOversight.entries.length} of {currentOversight.total_count}.
              </div>
            )}
          </div>
        </div>
      )}
      {selected && oversightError && !currentOversight && (
        <div className="bg-stadium-panel border border-stadium-border rounded-xl p-4 text-red-300 text-xs italic">
          Could not load oversight flags: {oversightError}
        </div>
      )}
    </div>
  );
}
