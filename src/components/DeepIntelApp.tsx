"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import RevenueEngine from "./RevenueEngine";
import AmbushRadar from "./AmbushRadar";
import StalenessBanner from "./StalenessBanner";

const PERSONAS = [
  { id: "steve",  name: "Steve Feuerstein",  role: "Founder / CEO",                   initials: "SF", color: "bg-gradient-to-br from-indigo-500 to-violet-600" },
  { id: "dave",   name: "Dave Whorton",      role: "CMO / Founding Partner",          initials: "DW", color: "bg-gradient-to-br from-emerald-500 to-teal-600" },
  { id: "sarah",  name: "Sarah Chen",        role: "Account Manager — Wells Fargo",   initials: "SC", color: "bg-gradient-to-br from-amber-500 to-orange-500" },
  { id: "jason",  name: "Jason Sroka",       role: "Chief AI Officer",                initials: "JS", color: "bg-gradient-to-br from-rose-500 to-pink-600" },
  { id: "ryan",   name: "Ryan Kooser",       role: "Sales Lead",                      initials: "RK", color: "bg-gradient-to-br from-blue-500 to-cyan-600" },
  { id: "michael", name: "Michael Robichaud", role: "Sales, Golf and Premium Events", initials: "MR", color: "bg-gradient-to-br from-lime-500 to-emerald-600" },
];

const SOURCES: Record<string, { label: string; dot: string; chip: string }> = {
  capital:    { label: "CAPITAL / M&A",       dot: "bg-violet-400",   chip: "bg-violet-500/10 text-violet-300 border-violet-500/30" },
  investment: { label: "SPORTS TECH INVESTMENTS", dot: "bg-lime-400", chip: "bg-lime-500/10 text-lime-300 border-lime-500/30" },
  client:     { label: "CLIENT NEWS",         dot: "bg-cyan-400",     chip: "bg-cyan-500/10 text-cyan-300 border-cyan-500/30" },
  deals:      { label: "SPONSORSHIP DEALS",   dot: "bg-amber-400",    chip: "bg-amber-500/10 text-amber-300 border-amber-500/30" },
  competitor: { label: "COMPETITOR INTEL",    dot: "bg-rose-400",     chip: "bg-rose-500/10 text-rose-300 border-rose-500/30" },
  property:   { label: "PROPERTY / LEAGUE",   dot: "bg-teal-400",     chip: "bg-teal-500/10 text-teal-300 border-teal-500/30" },
  athlete:    { label: "NIL / ATHLETES",      dot: "bg-fuchsia-400",  chip: "bg-fuchsia-500/10 text-fuchsia-300 border-fuchsia-500/30" },
  regulatory: { label: "REGULATORY",          dot: "bg-orange-400",   chip: "bg-orange-500/10 text-orange-300 border-orange-500/30" },
  safety:     { label: "BRAND SAFETY",        dot: "bg-red-400",      chip: "bg-red-500/10 text-red-300 border-red-500/30" },
  internal:   { label: "INTERNAL SIGNAL",     dot: "bg-emerald-400",  chip: "bg-emerald-500/10 text-emerald-300 border-emerald-500/30" },
  news:       { label: "SPORTS NEWS",         dot: "bg-sky-400",      chip: "bg-sky-500/10 text-sky-300 border-sky-500/30" },
};

const SEVERITY: Record<string, { label: string; dot: string; ring: string; glow: string; pulse: boolean }> = {
  critical: { label: "CRITICAL", dot: "bg-red-500",     ring: "ring-red-500/40",    glow: "shadow-critical", pulse: true  },
  high:     { label: "HIGH",     dot: "bg-amber-400",   ring: "ring-amber-400/40",  glow: "shadow-high",     pulse: false },
  medium:   { label: "MEDIUM",   dot: "bg-cyan-400",    ring: "ring-cyan-400/40",   glow: "",                pulse: false },
  low:      { label: "LOW",      dot: "bg-slate-400",   ring: "ring-slate-400/30",  glow: "",                pulse: false },
};

interface Item {
  id: string;
  source: string;
  source_category: string;
  source_name: string;
  url: string;
  headline: string;
  ai_summary: string;
  ai_actions: Record<string, string>;
  severity: string;
  persona_relevance: string[];
  tags: string[];
  published_at: string;
}

interface SalesContextAccount {
  account_id: string;
  name: string;
  confidence: number;
  link_type: string;
}

interface SalesContextOwner {
  user_id: string;
  name: string;
  confidence: number;
  source: string;
  reason: string | null;
}

interface SalesContext {
  item_id: string;
  accounts: SalesContextAccount[];
  recommended_owner: SalesContextOwner | null;
}

type SalesContextMap = Record<string, SalesContext>;

// Order 5 BP-4 — entity badges on item cards. Mirrors EntityBadge in
// src/lib/brand-property-store.ts. Defined locally to keep the client
// bundle lean.
interface EntityBadgeDTO {
  type: "brand" | "property";
  entity_id: string;
  canonical_name: string;
  sponsorship_id: string;
  designation: string;
}
type EntityBadgesMap = Record<string, EntityBadgeDTO[]>;
type ActivationBadgesMap = Record<string, boolean>;

function getErrorMessage(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

function ErrorState({
  title,
  message,
  onRetry,
}: {
  title: string;
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">
      <div className="font-display text-sm tracking-widest text-red-200">{title}</div>
      <div className="mt-1 text-xs text-red-100/80">{message}</div>
      <button
        type="button"
        onClick={onRetry}
        className="mt-3 text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
      >
        Retry
      </button>
    </div>
  );
}

interface BriefingResponse {
  user: { id: string; name: string; role: string };
  generated_at: string;
  morning_brief: string | null;
  top_three: Item[];
  sections: Record<string, Item[]>;
  worth_a_scan: Item[];
  sales_context?: SalesContextMap;
  total_items: number;
  source?: "stored" | "live";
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

function timeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "GOOD MORNING";
  if (hour < 17) return "GOOD AFTERNOON";
  return "GOOD EVENING";
}

function SourceBadge({ source }: { source: string }) {
  const s = SOURCES[source] || SOURCES.news;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${s.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot} mr-1.5`}></span>
      {s.label}
    </span>
  );
}

function SeverityBadge({ sev }: { sev: string }) {
  const s = SEVERITY[sev] || SEVERITY.low;
  return (
    <span className="inline-flex items-center text-[10px] font-bold tracking-wider text-stadium-muted">
      <span className={`w-2 h-2 rounded-full ${s.dot} mr-1.5 ring-2 ${s.ring} ${s.pulse ? "animate-pulse" : ""}`}></span>
      {s.label}
    </span>
  );
}

function AccountChips({ accounts }: { accounts: SalesContextAccount[] }) {
  if (!accounts || accounts.length === 0) return null;
  const visible = accounts.slice(0, 2);
  const more = accounts.length - visible.length;
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {visible.map((a) => (
        <span
          key={a.account_id}
          className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
          title={`Heuristic match · confidence ${a.confidence.toFixed(2)}`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mr-1.5"></span>
          {a.name}
        </span>
      ))}
      {more > 0 && (
        <span className="text-[10px] uppercase tracking-wider text-stadium-muted">+{more} more</span>
      )}
    </span>
  );
}

function OwnerBadge({
  owner,
  viewerPersona,
  onCorrect,
  correctedJustNow,
}: {
  owner: SalesContextOwner | null;
  viewerPersona?: string;
  onCorrect?: (correctedUserId: string) => void;
  correctedJustNow?: boolean;
}) {
  const [open, setOpen] = useState(false);
  if (!owner) return null;
  if (viewerPersona && owner.user_id === viewerPersona) return null;
  const firstName = owner.name.split(" ")[0];
  const isOverride = owner.source === "override" || correctedJustNow;
  const baseClass = isOverride
    ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/40"
    : "bg-amber-500/10 text-accent-gold border-amber-500/30";
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${baseClass} hover:opacity-90`}
        title={owner.reason || "heuristic recommendation"}
      >
        {isOverride && <span className="mr-1">✓</span>}
        RECOMMENDED FOR {firstName.toUpperCase()}
        {isOverride && <span className="ml-1 opacity-70">(corrected)</span>}
      </button>
      {open && onCorrect && (
        <div className="absolute z-20 top-full left-0 mt-1 w-56 bg-stadium-panel border border-stadium-border rounded-lg shadow-xl p-2">
          <div className="text-[10px] uppercase tracking-widest text-stadium-muted mb-2 px-1">
            Wrong owner? Pick the right one:
          </div>
          <div className="flex flex-wrap gap-1">
            {PERSONAS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  onCorrect(p.id);
                }}
                className="text-[10px] uppercase tracking-wider px-2 py-1 rounded border border-stadium-border bg-stadium-bg hover:border-accent-blue hover:text-accent-blue text-stadium-text transition-colors"
              >
                {p.name.split(" ")[0]}
              </button>
            ))}
          </div>
          <div className="text-[9px] text-stadium-muted px-1 mt-2 italic">
            Future items linked to the same accounts will route to your pick.
          </div>
        </div>
      )}
    </span>
  );
}

function ItemCard({
  item,
  compact = false,
  onFeedback,
  onOwnerCorrect,
  viewerPersona,
  salesContext,
  entityBadges,
  hasActivation,
  whyMatched,
  droppedReason,
}: {
  item: Item;
  compact?: boolean;
  onFeedback?: (action: string) => Promise<void> | void;
  onOwnerCorrect?: (correctedUserId: string) => void;
  viewerPersona?: string;
  salesContext?: SalesContext;
  entityBadges?: EntityBadgeDTO[];
  hasActivation?: boolean;
  whyMatched?: string;
  droppedReason?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [correctedJustNow, setCorrectedJustNow] = useState(false);
  const [feedbackPending, setFeedbackPending] = useState<string | null>(null);
  const [feedbackStatus, setFeedbackStatus] = useState<{
    action: string;
    ok: boolean;
    message: string;
  } | null>(null);
  // Pick which persona's action to display:
  //  - if a viewerPersona is set (My Briefing), prefer their action
  //  - else fall back to the primary persona's action (first in persona_relevance)
  //  - else fall back to any action present
  // When the displayed action is for someone OTHER than the viewer, show a
  // "Recommended action for <name>" label so the attribution is clear.
  const actions = item.ai_actions || {};
  const primaryPersonaId = item.persona_relevance?.[0];
  const fallbackPersonaId = primaryPersonaId && actions[primaryPersonaId] ? primaryPersonaId : Object.keys(actions)[0];
  const displayPersonaId = viewerPersona && actions[viewerPersona] ? viewerPersona : fallbackPersonaId;
  const displayAction = displayPersonaId ? actions[displayPersonaId] : "";
  const showAttributionLabel = displayPersonaId && (!viewerPersona || displayPersonaId !== viewerPersona);
  const attributionName = displayPersonaId ? PERSONAS.find((p) => p.id === displayPersonaId)?.name.split(" ")[0] : null;
  const sevSpec = SEVERITY[item.severity] || SEVERITY.low;
  const handleFeedback = async (action: string) => {
    if (!onFeedback || feedbackPending) return;
    setFeedbackPending(action);
    setFeedbackStatus(null);
    try {
      await onFeedback(action);
      setFeedbackStatus({
        action,
        ok: true,
        message: action === "save" ? "Saved." : "Feedback noted.",
      });
      window.setTimeout(() => {
        setFeedbackStatus((cur) => (cur?.action === action && cur.ok ? null : cur));
      }, 2500);
    } catch (e) {
      setFeedbackStatus({
        action,
        ok: false,
        message: getErrorMessage(e, "Could not save feedback."),
      });
    } finally {
      setFeedbackPending(null);
    }
  };
  return (
    <div className={`bg-stadium-panel border border-stadium-border rounded-xl p-4 hover:bg-stadium-panelHover hover:border-accent-blue/40 transition-all ${item.severity === "critical" ? `ring-1 ring-red-500/40 ${sevSpec.glow}` : ""}`}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <SourceBadge source={item.source_category} />
        <SeverityBadge sev={item.severity} />
        <span className="text-xs text-stadium-muted">·</span>
        <span className="text-xs text-stadium-muted font-mono">{timeAgo(item.published_at)}</span>
        <span className="text-xs text-stadium-muted">·</span>
        <span className="text-xs text-stadium-muted">{item.source_name}</span>
        {salesContext && salesContext.accounts.length > 0 && (
          <>
            <span className="text-xs text-stadium-muted">·</span>
            <AccountChips accounts={salesContext.accounts} />
          </>
        )}
        {salesContext?.recommended_owner && (
          <>
            <span className="text-xs text-stadium-muted">·</span>
            <OwnerBadge
              owner={salesContext.recommended_owner}
              viewerPersona={viewerPersona}
              correctedJustNow={correctedJustNow}
              onCorrect={
                onOwnerCorrect
                  ? (id) => {
                      setCorrectedJustNow(true);
                      onOwnerCorrect(id);
                    }
                  : undefined
              }
            />
          </>
        )}
        {hasActivation && (
          <>
            <span className="text-xs text-stadium-muted">|</span>
            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-amber-500/10 text-accent-gold border-amber-500/30">
              Activation
            </span>
          </>
        )}
      </div>
      {entityBadges && entityBadges.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-2">
          {entityBadges.map((b) => (
            <Link
              key={`${b.type}:${b.entity_id}:${b.designation}`}
              href={`/${b.type}/${b.entity_id}`}
              className={`inline-flex items-center text-[10px] uppercase tracking-wider font-display px-2 py-0.5 rounded border transition-colors ${
                b.type === "brand"
                  ? "border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10"
                  : "border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10"
              }`}
              title={`${b.type === "brand" ? "Brand" : "Property"}: ${b.canonical_name} (${b.designation.replace(/_/g, " ")})`}
            >
              {b.type === "brand" ? "B" : "P"}&nbsp;·&nbsp;{b.canonical_name}
            </Link>
          ))}
        </div>
      )}
      {whyMatched && (
        <div className="mb-1.5 text-[11px] italic text-accent-blue/90 leading-snug">
          Why this matched — {whyMatched}
        </div>
      )}
      {droppedReason && (
        <div className="mb-1.5 text-[11px] italic text-stadium-muted leading-snug">
          Hidden by curator — {droppedReason}
        </div>
      )}
      <h3 className="font-semibold text-white leading-snug mb-1.5">
        {item.url ? (
          <a href={item.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent-blue transition-colors">{item.headline}</a>
        ) : item.headline}
      </h3>
      <p className="text-sm text-stadium-text/80 leading-relaxed mb-2">{item.ai_summary}</p>
      {(expanded || !compact) && displayAction && (
        <div className="mt-3 bg-stadium-bg/60 border-l-2 border-accent-blue rounded-r-lg p-3">
          <div className="text-[10px] font-display tracking-widest text-accent-blue mb-1">
            {showAttributionLabel && attributionName ? `RECOMMENDED ACTION — ${attributionName.toUpperCase()}` : "RECOMMENDED ACTION"}
          </div>
          <div className="text-sm text-white">{displayAction}</div>
        </div>
      )}
      <div className="flex items-center gap-1.5 mt-3 flex-wrap">
        {(item.tags || []).slice(0, 5).map((t) => (
          <span key={t} className="text-[10px] text-stadium-muted bg-stadium-bg/60 border border-stadium-border px-2 py-0.5 rounded font-mono">#{t}</span>
        ))}
      </div>
      <div className="flex items-center justify-between mt-3 pt-3 border-t border-stadium-border">
        <div className="text-[10px] uppercase tracking-wider text-stadium-muted">
          For: <span className="text-stadium-text">{(item.persona_relevance || []).map((p) => PERSONAS.find((x) => x.id === p)?.name.split(" ")[0]).filter(Boolean).join(" · ") || "team"}</span>
        </div>
        <div className="flex items-center gap-1">
          {compact && (
            <button onClick={() => setExpanded(!expanded)} className="text-[10px] uppercase tracking-wider px-2 py-1 text-stadium-muted hover:text-accent-blue hover:bg-stadium-bg rounded transition-colors">
              {expanded ? "Hide action" : "Show action"}
            </button>
          )}
          {feedbackStatus && (
            <span
              className={`text-[10px] uppercase tracking-wider ${
                feedbackStatus.ok ? "text-emerald-300" : "text-red-300"
              }`}
            >
              {feedbackStatus.message}
            </span>
          )}
          <button
            type="button"
            disabled={!!feedbackPending || !onFeedback}
            onClick={() => handleFeedback("thumbs_up")}
            className="text-xs px-2 py-1 text-stadium-muted hover:text-emerald-400 hover:bg-stadium-bg rounded transition-colors disabled:opacity-40"
          >
            👍
          </button>
          <button
            type="button"
            disabled={!!feedbackPending || !onFeedback}
            onClick={() => handleFeedback("thumbs_down")}
            className="text-xs px-2 py-1 text-stadium-muted hover:text-red-400 hover:bg-stadium-bg rounded transition-colors disabled:opacity-40"
          >
            👎
          </button>
          <button
            type="button"
            disabled={!!feedbackPending || !onFeedback}
            onClick={() => handleFeedback("save")}
            className="text-[10px] uppercase tracking-wider px-2 py-1 text-stadium-muted hover:text-accent-blue hover:bg-stadium-bg rounded transition-colors disabled:opacity-40"
          >
            {feedbackPending === "save" ? "Saving" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

function UserBadge({ userId, userName, userRole }: { userId: string; userName: string; userRole: string }) {
  const persona = PERSONAS.find((p) => p.id === userId);
  const color = persona?.color || "bg-gradient-to-br from-slate-500 to-slate-700";
  const initials = persona?.initials || userId.slice(0, 2).toUpperCase();
  const onSignOut = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/login";
    }
  };
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-stadium-panel ring-1 ring-accent-blue/30">
        <span className={`w-8 h-8 rounded-full ${color} text-white text-xs font-bold flex items-center justify-center shadow-sm`}>{initials}</span>
        <div className="text-left">
          <div className="text-xs font-semibold leading-tight text-white">{userName.split(" ")[0]}</div>
          <div className="text-[9px] uppercase tracking-wider leading-tight text-stadium-muted">{userRole.split(" / ")[0].split(" — ")[0]}</div>
        </div>
      </div>
      <button
        onClick={onSignOut}
        className="text-[10px] uppercase tracking-widest font-display px-2.5 py-1.5 rounded-lg text-stadium-muted hover:text-accent-blue hover:bg-stadium-panel transition-colors"
        title="Sign out"
      >
        Sign Out
      </button>
    </div>
  );
}

export function MyBriefing({ personaId }: { personaId: string }) {
  const [data, setData] = useState<BriefingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/briefing/${personaId}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${r.status}`);
        return j as BriefingResponse;
      })
      .then((j) => {
        if (!active) return;
        setData(j);
      })
      .catch((e) => {
        if (!active) return;
        setError(getErrorMessage(e, "Could not load your briefing."));
        setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [personaId, retryNonce]);

  const sendFeedback = async (item_id: string, action: string) => {
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: personaId, item_id, action }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
    }
  };

  const sendOwnerCorrection = (item_id: string, corrected_user_id: string) => {
    fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        item_id,
        action: "thumbs_down",
        owner_correct: false,
        corrected_user_id,
      }),
    }).catch(() => {});
  };

  if (loading) return <div className="text-center py-12 text-stadium-muted">Loading briefing…</div>;
  if (error) {
    return (
      <ErrorState
        title="Briefing unavailable"
        message={error}
        onRetry={() => setRetryNonce((n) => n + 1)}
      />
    );
  }
  if (!data || !data.user) return <div className="text-center py-12 text-stadium-muted">No briefing is available yet. New source signals will appear here once they are ready.</div>;

  const sectionKeys = Object.keys(data.sections || {}).sort(
    (a, b) => Object.keys(SOURCES).indexOf(a) - Object.keys(SOURCES).indexOf(b)
  );
  const worthAScan = data.worth_a_scan || [];

  return (
    <div className="space-y-8">
      <div className="relative bg-gradient-to-br from-stadium-panel via-stadium-bg to-stadium-bg border border-accent-blue/30 rounded-2xl p-6 overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent-blue to-transparent"></div>
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-accent-blue/10 rounded-full blur-3xl"></div>
        <div className="relative">
          <div className="text-[10px] font-display tracking-widest text-accent-gold mb-2">{new Date().toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric" }).toUpperCase()}</div>
          <h1 className="font-display text-4xl tracking-wide text-white mb-3">{timeOfDayGreeting()}, {data.user.name.split(" ")[0].toUpperCase()}.</h1>
          {data.morning_brief ? (
            <div className="mt-2 pl-3 border-l-2 border-accent-blue">
              <p className="text-stadium-text leading-relaxed italic">{data.morning_brief}</p>
            </div>
          ) : data.total_items > 0 ? (
            <p className="text-stadium-text/80 leading-relaxed">
              Your DeepIntel briefing is ready. <span className="text-accent-blue font-semibold">{data.top_three?.length || 0} top items</span> today, drawn from <span className="text-accent-blue font-semibold">{sectionKeys.length + 1} source streams</span>.
            </p>
          ) : (
            <p className="text-stadium-text/80 leading-relaxed">
              No new items above your threshold. We&apos;ll keep watching.
            </p>
          )}
          {data.morning_brief && data.total_items === 0 && worthAScan.length > 0 && (
            <p className="mt-3 text-stadium-text/80 leading-relaxed">
              No new items above your threshold. We&apos;ll keep watching.
            </p>
          )}
        </div>
      </div>

      {(data.top_three || []).length > 0 && (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-1 h-6 bg-accent-gold rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">TOP TO ACT ON TODAY</h2>
          </div>
          <div className="space-y-3">
            {data.top_three.map((it: Item) => (
              <ItemCard key={it.id} item={it} compact={false} viewerPersona={personaId} salesContext={data.sales_context?.[it.id]} onFeedback={(a) => sendFeedback(it.id, a)} onOwnerCorrect={(uid) => sendOwnerCorrection(it.id, uid)} />
            ))}
          </div>
        </div>
      )}

      {data.total_items === 0 && worthAScan.length > 0 && (
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">WORTH A SCAN</h2>
          </div>
          <p className="mb-4 text-xs text-stadium-muted">
            Below your threshold, included so the picture is never blank.
          </p>
          <div className="space-y-3">
            {worthAScan.map((it: Item) => (
              <ItemCard key={it.id} item={it} compact={true} viewerPersona={personaId} salesContext={data.sales_context?.[it.id]} onFeedback={(a) => sendFeedback(it.id, a)} onOwnerCorrect={(uid) => sendOwnerCorrection(it.id, uid)} />
            ))}
          </div>
        </div>
      )}

      {sectionKeys.map((k) => (
        <div key={k}>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className={`w-1 h-6 ${SOURCES[k]?.dot || "bg-sky-400"} rounded-full`}></div>
              <h2 className="font-display text-lg tracking-widest text-white">{SOURCES[k]?.label || k.toUpperCase()}</h2>
            </div>
            <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">{data.sections[k].length} items</span>
          </div>
          <div className="space-y-3">
            {data.sections[k].map((it: Item) => (
              <ItemCard key={it.id} item={it} compact={true} viewerPersona={personaId} salesContext={data.sales_context?.[it.id]} onFeedback={(a) => sendFeedback(it.id, a)} onOwnerCorrect={(uid) => sendOwnerCorrection(it.id, uid)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TeamFeed() {
  const [items, setItems] = useState<Item[]>([]);
  const [salesContext, setSalesContext] = useState<SalesContextMap>({});
  const [entityBadges, setEntityBadges] = useState<EntityBadgesMap>({});
  const [activationBadges, setActivationBadges] = useState<ActivationBadgesMap>({});
  const [filter, setFilter] = useState("all");
  const [sort, setSort] = useState("severity");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ source: filter, sort });
    fetch(`/api/feed?${params}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${r.status}`);
        return j;
      })
      .then((j) => {
        if (!active) return;
        setItems(j.items || []);
        setSalesContext(j.sales_context || {});
        setEntityBadges(j.entity_badges || {});
        setActivationBadges(j.activation_badges || {});
      })
      .catch((e) => {
        if (!active) return;
        setError(getErrorMessage(e, "Could not load the team feed."));
        setItems([]);
        setSalesContext({});
        setEntityBadges({});
        setActivationBadges({});
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filter, sort, retryNonce]);

  const sendFeedback = async (item_id: string, action: string) => {
    const res = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ item_id, action }),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
        <div className="flex items-start justify-between mb-4 gap-4 flex-wrap">
          <div>
            <h1 className="font-display text-3xl tracking-wide text-white mb-1">TEAM INTEL FEED</h1>
            <p className="text-sm text-stadium-text/70">Every signal across SportsBiz, in one place. <span className="text-accent-blue font-semibold">{items.length} items</span> in the last 72 hours.</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-wider text-stadium-muted">Sort:</span>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="text-xs border border-stadium-border rounded px-2 py-1 bg-stadium-bg text-stadium-text focus:outline-none focus:ring-1 focus:ring-accent-blue">
              <option value="severity">Highest severity</option>
              <option value="recent">Most recent</option>
            </select>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap pt-3 border-t border-stadium-border">
          <button onClick={() => setFilter("all")}
            className={`text-[10px] uppercase tracking-wider font-semibold px-3 py-1.5 rounded-full border transition-all ${filter === "all" ? "bg-accent-blue text-stadium-bg border-accent-blue shadow-[0_0_12px_rgba(0,180,216,0.4)]" : "bg-stadium-bg text-stadium-muted border-stadium-border hover:border-accent-blue/50 hover:text-accent-blue"}`}>
            All sources
          </button>
          {Object.entries(SOURCES).map(([k, v]) => (
            <button key={k} onClick={() => setFilter(k)}
              className={`inline-flex items-center text-[10px] uppercase tracking-wider font-semibold px-3 py-1.5 rounded-full border transition-all ${filter === k ? "bg-accent-blue text-stadium-bg border-accent-blue shadow-[0_0_12px_rgba(0,180,216,0.4)]" : "bg-stadium-bg text-stadium-muted border-stadium-border hover:border-accent-blue/50 hover:text-accent-blue"}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${v.dot} mr-1.5`}></span>
              {v.label}
            </button>
          ))}
        </div>
      </div>
      {loading ? <div className="text-center py-12 text-stadium-muted">Loading feed…</div>
        : error ? <ErrorState title="Feed unavailable" message={error} onRetry={() => setRetryNonce((n) => n + 1)} />
        : items.length === 0 ? <div className="text-center py-12 text-stadium-muted">No items match. Try a different filter or check back after the next source refresh.</div>
        : <div className="space-y-3">{items.map((it) => <ItemCard key={it.id} item={it} compact={true} salesContext={salesContext[it.id]} entityBadges={entityBadges[it.id]} hasActivation={activationBadges[it.id] === true} onOwnerCorrect={(uid) => {
            fetch("/api/feedback", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ item_id: it.id, action: "thumbs_down", owner_correct: false, corrected_user_id: uid }),
            }).catch(() => {});
          }} onFeedback={(a) => sendFeedback(it.id, a)} />)}</div>}
    </div>
  );
}

interface CuratedItemDTO {
  item_id: string;
  rank: number;
  why_matched: string;
  sportsbiz_relevance: number;
}
interface DroppedItemDTO {
  item_id: string;
  reason: string;
}
interface CuratorDTO {
  kept: CuratedItemDTO[];
  dropped: DroppedItemDTO[];
  theme: string | null;
}

// Order 4 Knowledge Base mode types — local to this component so we
// don't drag the full @/types surface into the client bundle.
type AskMode = "feed" | "knowledge_base";

interface KnowledgeBaseCitationDTO {
  corpus_id: string;
  title: string;
  source_kind: string;
  cited_in_answer: boolean;
}
interface KnowledgeBaseSynthesisDTO {
  answer_markdown: string | null;
  status: string;
  validation_reason: string | null;
  citations: KnowledgeBaseCitationDTO[];
}
interface KnowledgeItemRowDTO {
  id: string;
  source_kind: string;
  title: string;
  body_markdown: string;
  source_url: string | null;
  verification_status: string;
  ingested_at: string;
  similarity: number;
}

const KB_NO_INFO_PREFIX = "The knowledge base does not have this information.";
const CITATION_RE = /\[corpus_id:([A-Za-z0-9_-]+)\]/g;

// Render synthesis markdown with citation tags replaced by clickable
// pills that scroll the matching Sources-used card into view + open
// the corpus detail drawer. Keeps the rendering purely client-side
// — markdown formatting (paragraph breaks, lists) is intentionally
// simple here, matching the Outreach generator's approach.
function renderAnswerMarkdown(
  text: string,
  onCite: (corpus_id: string) => void
): React.ReactNode {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  CITATION_RE.lastIndex = 0;
  let key = 0;
  while ((m = CITATION_RE.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(<span key={key++}>{text.slice(last, m.index)}</span>);
    }
    const id = m[1];
    parts.push(
      <button
        key={key++}
        type="button"
        onClick={() => onCite(id)}
        className="inline-flex items-center text-[10px] uppercase tracking-wider font-mono px-1.5 py-0.5 rounded border border-accent-blue/40 text-accent-blue bg-accent-blue/10 hover:bg-accent-blue/20 transition-colors align-baseline mx-0.5"
        title={`Citation [corpus_id:${id}] — click to view source`}
      >
        {id.slice(0, 8)}
      </button>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    parts.push(<span key={key++}>{text.slice(last)}</span>);
  }
  return parts;
}

function KnowledgeBaseItemCard({
  item,
  whyMatched,
  isCited,
  onOpenDetail,
}: {
  item: KnowledgeItemRowDTO;
  whyMatched: string | null;
  isCited: boolean;
  onOpenDetail: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpenDetail}
      className={`w-full text-left bg-stadium-panel border rounded-xl p-4 transition-colors hover:border-accent-blue/50 ${
        isCited ? "border-accent-blue/40" : "border-stadium-border"
      }`}
    >
      <div className="flex items-baseline justify-between gap-2 flex-wrap">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded border border-stadium-border text-stadium-muted">
            {item.source_kind}
          </span>
          <span
            className={`text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded border ${
              item.verification_status === "canonical"
                ? "border-emerald-500/40 text-emerald-200 bg-emerald-500/10"
                : "border-cyan-500/40 text-cyan-200 bg-cyan-500/10"
            }`}
          >
            {item.verification_status}
          </span>
          {isCited && (
            <span className="text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded border border-accent-blue/40 text-accent-blue bg-accent-blue/10">
              cited
            </span>
          )}
        </div>
        <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
          id:{item.id.slice(0, 8)}
        </span>
      </div>
      <div className="text-sm text-stadium-text mt-2 font-medium break-words">
        {item.title}
      </div>
      {whyMatched && (
        <div className="text-xs text-stadium-text/70 italic mt-1.5">
          {whyMatched}
        </div>
      )}
    </button>
  );
}

function Search() {
  const [q, setQ] = useState("");
  const [askMode, setAskMode] = useState<AskMode>("feed");
  const [results, setResults] = useState<Item[]>([]);
  const [kbItems, setKbItems] = useState<KnowledgeItemRowDTO[]>([]);
  const [curator, setCurator] = useState<CuratorDTO | null>(null);
  const [curatorStatus, setCuratorStatus] = useState<string>("");
  const [synthesis, setSynthesis] = useState<KnowledgeBaseSynthesisDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [respMode, setRespMode] = useState<string>("");
  const [showDropped, setShowDropped] = useState(false);
  const [drawerCorpusId, setDrawerCorpusId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Search runs on explicit submit (Enter / button / suggestion click) — NOT
  // on every keystroke. Each call hits OpenAI's embeddings API; per-keystroke
  // would burn the budget.
  const run = async (query: string, mode: AskMode) => {
    if (!query.trim()) { setResults([]); setKbItems([]); setSynthesis(null); setHasSearched(false); return; }
    setLoading(true);
    setHasSearched(true);
    setShowDropped(false);
    setDrawerCorpusId(null);
    setError(null);
    try {
      const res = await fetch("/api/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, mode }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setRespMode(j.mode || "");
      setCurator(j.curator || null);
      setCuratorStatus(j.curator_status || "");
      if (mode === "knowledge_base") {
        setKbItems(Array.isArray(j.items) ? (j.items as KnowledgeItemRowDTO[]) : []);
        setResults([]);
        setSynthesis(j.synthesis ?? null);
      } else {
        setResults(Array.isArray(j.items) ? (j.items as Item[]) : []);
        setKbItems([]);
        setSynthesis(null);
      }
    } catch (e) {
      setError(getErrorMessage(e, "Search failed."));
      setResults([]);
      setKbItems([]);
      setSynthesis(null);
      setCurator(null);
      setCuratorStatus("");
      setRespMode("");
    } finally { setLoading(false); }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    run(q, askMode);
  };

  const onSuggestion = (s: string) => {
    setQ(s);
    run(s, askMode);
  };

  const onSwitchMode = (next: AskMode) => {
    if (next === askMode) return;
    setAskMode(next);
    // Reset results when switching so the user doesn't see stale
    // cards from the other mode under the new toggle.
    setResults([]);
    setKbItems([]);
    setSynthesis(null);
    setCurator(null);
    setCuratorStatus("");
    setHasSearched(false);
    setDrawerCorpusId(null);
  };

  const feedSuggestions = [
    "competitor moves in AI",
    "anchor sponsor at risk",
    "PGA TOUR sponsorship news",
    "Wells Fargo earnings",
    "NIL ruling",
    "agent framework launch",
  ];
  const kbSuggestions = [
    "What is an upfront",
    "What does AOR mean",
    "Who are the PGA TOUR's largest sponsors",
    "Define Powered By in sponsorship",
    "What is a presenting sponsor",
  ];
  const suggestions = askMode === "knowledge_base" ? kbSuggestions : feedSuggestions;

  const drawerItem = drawerCorpusId
    ? kbItems.find((k) => k.id === drawerCorpusId) ?? null
    : null;

  return (
    <div className="space-y-4">
      <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-6">
        <h1 className="font-display text-3xl tracking-wide text-white mb-1">ASK DEEPINTEL</h1>
        <p className="text-sm text-stadium-text/70 mb-4">
          {askMode === "knowledge_base"
            ? "Cited answers from the Sports Biz Knowledge Base. The chatbot grounds every claim in indexed corpus content — terminology, deal histories, press releases."
            : "Semantic search across every source agent. Type a phrase, hit Enter — results match by meaning, not keyword."}
        </p>
        <div className="flex items-center gap-1 mb-4">
          <button
            type="button"
            onClick={() => onSwitchMode("feed")}
            className={`text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border transition-colors ${
              askMode === "feed"
                ? "bg-accent-blue text-stadium-bg border-accent-blue"
                : "border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
            }`}
          >
            Search the feed
          </button>
          <button
            type="button"
            onClick={() => onSwitchMode("knowledge_base")}
            className={`text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border transition-colors ${
              askMode === "knowledge_base"
                ? "bg-accent-blue text-stadium-bg border-accent-blue"
                : "border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
            }`}
          >
            Ask the Knowledge Base
          </button>
        </div>
        <form onSubmit={onSubmit} className="relative">
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={
              askMode === "knowledge_base"
                ? "Ask a training question — terminology, deal history, sponsorship vocabulary…"
                : "Ask anything about your accounts, the market, or your watchlist…"
            }
            className="w-full px-4 py-3 pr-24 text-base bg-stadium-bg border border-stadium-border rounded-xl text-white placeholder:text-stadium-muted focus:outline-none focus:ring-2 focus:ring-accent-blue/60 focus:border-accent-blue/60 transition-all"
          />
          <button
            type="submit"
            disabled={!q.trim() || loading}
            className="absolute right-2 top-1/2 -translate-y-1/2 px-3 py-1.5 bg-accent-blue text-stadium-bg rounded-lg font-display tracking-widest text-xs hover:bg-cyan-400 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {loading ? "…" : askMode === "knowledge_base" ? "ASK" : "SEARCH"}
          </button>
        </form>
        {!hasSearched && (
          <div className="mt-4">
            <div className="text-[10px] font-display tracking-widest text-stadium-muted mb-2">TRY</div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} onClick={() => onSuggestion(s)}
                  className="text-xs px-3 py-1.5 rounded-full border border-stadium-border bg-stadium-bg text-stadium-text hover:border-accent-blue/50 hover:text-accent-blue transition-colors">
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {hasSearched && error && !loading && (
        <ErrorState
          title={askMode === "knowledge_base" ? "Knowledge Base unavailable" : "Search unavailable"}
          message={error}
          onRetry={() => run(q, askMode)}
        />
      )}

      {/* Knowledge Base mode rendering */}
      {hasSearched && !error && askMode === "knowledge_base" && (loading
        ? <div className="text-center py-12 text-stadium-muted">Asking the Knowledge Base…</div>
        : (() => {
            const citedSet = new Set((synthesis?.citations ?? []).filter((c) => c.cited_in_answer).map((c) => c.corpus_id));
            const keptByCorpusId = new Map<string, CuratedItemDTO>();
            for (const k of curator?.kept ?? []) keptByCorpusId.set(k.item_id, k);
            const answerOk =
              synthesis !== null &&
              synthesis.status === "ok" &&
              typeof synthesis.answer_markdown === "string" &&
              synthesis.answer_markdown.length > 0;
            return (
              <div className="space-y-4">
                {/* Answer block */}
                <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
                  <div className="text-[10px] font-display tracking-widest text-accent-blue mb-2">ANSWER</div>
                  {answerOk ? (
                    <div className="text-sm text-stadium-text whitespace-pre-wrap leading-relaxed">
                      {renderAnswerMarkdown(synthesis!.answer_markdown!, setDrawerCorpusId)}
                    </div>
                  ) : (
                    <div className="text-sm text-stadium-text/80">
                      {KB_NO_INFO_PREFIX} A press release, a definitions page, or a deal-history entry in the corpus would help.
                      {synthesis?.validation_reason && (
                        <div className="mt-2 text-[10px] uppercase tracking-wider text-stadium-muted font-mono italic">
                          status: {synthesis.status}
                          {synthesis.validation_reason ? ` · ${synthesis.validation_reason}` : ""}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Citations block — hidden on fallback per Spec §2.4 */}
                {answerOk && synthesis!.citations.filter((c) => c.cited_in_answer).length > 0 && (
                  <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
                    <div className="text-[10px] font-display tracking-widest text-accent-blue mb-3">CITATIONS</div>
                    <div className="space-y-1.5">
                      {synthesis!.citations
                        .filter((c) => c.cited_in_answer)
                        .map((c) => (
                          <button
                            key={c.corpus_id}
                            type="button"
                            onClick={() => setDrawerCorpusId(c.corpus_id)}
                            className="w-full text-left text-xs text-stadium-text hover:text-accent-blue transition-colors font-mono"
                          >
                            <span className="text-accent-blue">[corpus_id:{c.corpus_id.slice(0, 8)}]</span>
                            <span className="text-stadium-muted mx-1">·</span>
                            <span>{c.title}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                {/* Sources used (curator kept set) — always rendered so the
                    admin can judge whether a corpus update is needed even in
                    the fallback state */}
                <div>
                  <div className="text-[10px] font-display tracking-widest text-accent-blue mb-2">
                    SOURCES USED ({kbItems.length})
                  </div>
                  {kbItems.length === 0 ? (
                    <div className="text-center py-8 text-stadium-muted">
                      No Knowledge Base sources matched. Add reference material in Knowledge Admin to surface this question.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {kbItems.map((item) => {
                        const kept = keptByCorpusId.get(item.id);
                        return (
                          <KnowledgeBaseItemCard
                            key={item.id}
                            item={item}
                            whyMatched={kept?.why_matched ?? null}
                            isCited={citedSet.has(item.id)}
                            onOpenDetail={() => setDrawerCorpusId(item.id)}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Detail drawer */}
                {drawerItem && (
                  <div
                    className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-start justify-end"
                    onClick={() => setDrawerCorpusId(null)}
                  >
                    <div
                      className="bg-stadium-panel border border-stadium-border w-full max-w-xl h-full overflow-y-auto p-6"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-baseline justify-between flex-wrap gap-2">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="text-[10px] uppercase tracking-wider font-mono px-2 py-0.5 rounded border border-stadium-border text-stadium-muted">
                            {drawerItem.source_kind}
                          </span>
                          <span className="text-[10px] uppercase tracking-wider font-mono text-stadium-muted">
                            id:{drawerItem.id.slice(0, 8)}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDrawerCorpusId(null)}
                          className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
                        >
                          Close
                        </button>
                      </div>
                      <h2 className="font-display text-lg tracking-wide text-white mt-3">{drawerItem.title}</h2>
                      {drawerItem.source_url && (
                        <a
                          href={drawerItem.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[11px] text-accent-blue hover:underline mt-1 break-all block"
                        >
                          {drawerItem.source_url}
                        </a>
                      )}
                      <pre className="whitespace-pre-wrap text-xs text-stadium-text/85 font-mono mt-4 bg-stadium-bg/60 border border-stadium-border rounded-lg p-3">
                        {drawerItem.body_markdown}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })()
      )}

      {/* Feed mode rendering — unchanged from v0.1 */}
      {hasSearched && !error && askMode === "feed" && (loading
        ? <div className="text-center py-12 text-stadium-muted">Searching…</div>
        : (() => {
            const itemsById = new Map(results.map((r) => [r.id, r]));
            const keptCardsRaw = curator
              ? curator.kept
                  .map((k) => ({ k, item: itemsById.get(k.item_id) }))
                  .filter((x): x is { k: CuratedItemDTO; item: Item } => Boolean(x.item))
              : [];
            const droppedCards = curator
              ? curator.dropped
                  .map((d) => ({ d, item: itemsById.get(d.item_id) }))
                  .filter((x): x is { d: DroppedItemDTO; item: Item } => Boolean(x.item))
              : [];
            const useCurator =
              !!curator &&
              curatorStatus === "ok" &&
              (keptCardsRaw.length > 0 || results.length === 0);
            const keptCards = useCurator ? keptCardsRaw : [];
            const showUnavailableNotice =
              respMode === "semantic" &&
              !useCurator &&
              curatorStatus &&
              curatorStatus !== "ok" &&
              curatorStatus !== "skipped_keyword" &&
              curatorStatus !== "too_few_items";
            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between mb-1">
                  <div className="text-[10px] font-display tracking-widest text-accent-blue">
                    {(useCurator ? keptCards.length : results.length)} {(useCurator ? keptCards.length : results.length) === 1 ? "RESULT" : "RESULTS"}
                  </div>
                  {respMode && <div className="text-[10px] uppercase tracking-wider text-stadium-muted">{respMode === "semantic" ? "Semantic" : "Keyword fallback"}</div>}
                </div>
                {useCurator && curator!.theme && (
                  <div className="text-[11px] italic text-stadium-muted/90 mb-1">{curator!.theme}</div>
                )}
                {showUnavailableNotice && (
                  <div className="text-[10px] uppercase tracking-wider text-stadium-muted/80 mb-1 italic">
                    Curator unavailable — showing semantic-match order
                  </div>
                )}
                {useCurator
                  ? keptCards.map(({ k, item }) => (
                      <ItemCard key={item.id} item={item} compact={true} whyMatched={k.why_matched} />
                    ))
                  : results.map((it) => <ItemCard key={it.id} item={it} compact={true} />)
                }
                {results.length === 0 && <div className="text-center py-12 text-stadium-muted">No matches.</div>}
                {useCurator && droppedCards.length > 0 && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowDropped((v) => !v)}
                      className="mt-3 text-[10px] uppercase tracking-widest text-stadium-muted hover:text-accent-blue transition-colors"
                    >
                      {showDropped ? `▾ Hide ${droppedCards.length} curated-out` : `▸ +${droppedCards.length} hidden by curator`}
                    </button>
                    {showDropped && (
                      <div className="space-y-3 mt-3 opacity-70">
                        {droppedCards.map(({ d, item }) => (
                          <ItemCard key={item.id} item={item} compact={true} droppedReason={d.reason} />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()
      )}
    </div>
  );
}

interface DealCard {
  deal_id: string;
  deal_name: string;
  account_name: string;
  end_date: string | null;
  renewal_target_date: string | null;
  days_to_renewal: number | null;
  amount: number | null;
  currency: string | null;
  task_id: string | null;
  task_due_date: string | null;
  task_status: string | null;
  escalation_state: string | null;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  notes: string | null;
}

interface MaintenanceDashboardResponse {
  upcoming_renewals: DealCard[];
  overdue_followups: DealCard[];
  escalations: DealCard[];
  generated_at: string;
}

function formatMoney(amount: number | null, currency: string | null): string {
  if (amount === null || amount === undefined) return "";
  const c = currency || "USD";
  if (amount >= 1_000_000) return `${c} ${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `${c} ${(amount / 1_000).toFixed(0)}K`;
  return `${c} ${amount}`;
}

function formatMetricValue(value: string | null): string {
  return value || "not set";
}

function DealOpsCard({ card, tone, onMark }: { card: DealCard; tone: "renewal" | "overdue" | "escalation"; onMark: (taskId: string) => void }) {
  const ringClass =
    tone === "overdue"
      ? "border-red-500/40 ring-1 ring-red-500/30"
      : tone === "escalation"
      ? "border-amber-500/40 ring-1 ring-amber-500/30"
      : "border-stadium-border";
  const dueLabel =
    card.days_to_renewal === null
      ? "no renewal date"
      : card.days_to_renewal < 0
      ? `${Math.abs(card.days_to_renewal)} days overdue`
      : card.days_to_renewal === 0
      ? "renewal target today"
      : `renewal in ${card.days_to_renewal} days`;
  return (
    <div className={`bg-stadium-panel rounded-xl p-4 border ${ringClass} hover:bg-stadium-panelHover transition-all`}>
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-cyan-500/10 text-cyan-300 border-cyan-500/30">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 mr-1.5"></span>
          {card.account_name}
        </span>
        <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">{dueLabel}</span>
        {card.escalation_state === "aged" && (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-amber-500/10 text-accent-gold border-amber-500/30">
            ESCALATED — AGED
          </span>
        )}
        {card.task_status === "overdue" && (
          <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border bg-red-500/10 text-red-300 border-red-500/30">
            OVERDUE
          </span>
        )}
      </div>
      <h3 className="font-semibold text-white leading-snug mb-3">{card.deal_name}</h3>
      <div className="grid sm:grid-cols-4 gap-2 mb-3">
        <div className="rounded-lg border border-stadium-border bg-stadium-bg/50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted mb-0.5">Term ends</div>
          <div className="text-xs font-mono text-white">{formatMetricValue(card.end_date)}</div>
        </div>
        <div className="rounded-lg border border-stadium-border bg-stadium-bg/50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted mb-0.5">Renewal target</div>
          <div className="text-xs font-mono text-white">{formatMetricValue(card.renewal_target_date)}</div>
        </div>
        <div className="rounded-lg border border-stadium-border bg-stadium-bg/50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted mb-0.5">Annual value</div>
          <div className="text-xs font-mono text-white">{card.amount !== null ? formatMoney(card.amount, card.currency) : "not set"}</div>
        </div>
        <div className="rounded-lg border border-stadium-border bg-stadium-bg/50 px-3 py-2">
          <div className="text-[10px] uppercase tracking-wider text-stadium-muted mb-0.5">Owner</div>
          <div className="text-xs text-white">
            {card.assigned_user_name ? (
              <span className="text-accent-gold font-semibold">{card.assigned_user_name.split(" ")[0]}</span>
            ) : (
              "not set"
            )}
          </div>
        </div>
      </div>
      {card.notes && (
        <p className="text-xs text-stadium-text/70 italic mb-2">{card.notes}</p>
      )}
      {card.task_id && card.task_status !== "done" && (
        <div className="flex items-center gap-2 mt-3">
          <button
            onClick={() => onMark(card.task_id!)}
            className="text-[10px] uppercase tracking-wider px-3 py-1.5 rounded border border-accent-blue/40 text-accent-blue hover:bg-accent-blue hover:text-stadium-bg transition-colors"
          >
            Record follow-up
          </button>
          {card.task_due_date && (
            <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">task due {card.task_due_date}</span>
          )}
        </div>
      )}
    </div>
  );
}

function DealOps() {
  const [data, setData] = useState<MaintenanceDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetch("/api/deals/maintenance/dashboard")
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${r.status}`);
        return j as MaintenanceDashboardResponse;
      })
      .then((j) => {
        if (!active) return;
        setData(j);
      })
      .catch((e) => {
        if (!active) return;
        setError(getErrorMessage(e, "Could not load deal ops."));
        setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshNonce]);

  const markFollowup = async (taskId: string) => {
    let shouldRefresh = false;
    try {
      const res = await fetch(`/api/tasks/${taskId}/mark-followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: "Follow-up recorded from Deal Ops." }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      }
      setError(null);
      shouldRefresh = true;
    } catch (e) {
      setError(getErrorMessage(e, "Could not mark the task followed up."));
    } finally {
      if (shouldRefresh) setRefreshNonce((n) => n + 1);
    }
  };

  if (loading) return <div className="text-center py-12 text-stadium-muted">Loading deal ops…</div>;
  if (error && !data) {
    return (
      <ErrorState
        title="Deal Ops unavailable"
        message={error}
        onRetry={() => setRefreshNonce((n) => n + 1)}
      />
    );
  }
  if (!data) return <div className="text-center py-12 text-stadium-muted">No deal data yet.</div>;

  const empty =
    data.upcoming_renewals.length === 0 &&
    data.overdue_followups.length === 0 &&
    data.escalations.length === 0;

  return (
    <div className="space-y-8">
      <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
        <h1 className="font-display text-3xl tracking-wide text-white mb-1">DEAL OPS</h1>
        <p className="text-sm text-stadium-text/70">
          Sponsorship lifecycle dashboard. <span className="text-accent-blue font-semibold">{data.upcoming_renewals.length}</span> upcoming · <span className="text-red-300 font-semibold">{data.overdue_followups.length}</span> overdue · <span className="text-accent-gold font-semibold">{data.escalations.length}</span> escalated.
        </p>
      </div>

      {error && (
        <ErrorState
          title="Deal Ops action failed"
          message={error}
          onRetry={() => setRefreshNonce((n) => n + 1)}
        />
      )}

      {empty && (
        <div className="text-center py-12 text-stadium-muted">
          No deals are tracked yet. Renewal and follow-up work will appear here once deals are added.
        </div>
      )}

      {data.upcoming_renewals.length > 0 && (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">UPCOMING RENEWALS</h2>
          </div>
          <div className="space-y-3">
            {data.upcoming_renewals.map((c) => (
              <DealOpsCard key={c.deal_id} card={c} tone="renewal" onMark={markFollowup} />
            ))}
          </div>
        </div>
      )}

      {data.overdue_followups.length > 0 && (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-1 h-6 bg-red-500 rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">OVERDUE FOLLOW-UPS</h2>
          </div>
          <div className="space-y-3">
            {data.overdue_followups.map((c) => (
              <DealOpsCard key={c.task_id || c.deal_id} card={c} tone="overdue" onMark={markFollowup} />
            ))}
          </div>
        </div>
      )}

      {data.escalations.length > 0 && (
        <div>
          <div className="flex items-center gap-3 mb-4">
            <div className="w-1 h-6 bg-accent-gold rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">ESCALATIONS</h2>
          </div>
          <div className="space-y-3">
            {data.escalations.map((c) => (
              <DealOpsCard key={c.task_id || c.deal_id} card={c} tone="escalation" onMark={markFollowup} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface DeepIntelAppProps {
  userId: string;
  userName: string;
  userRole: string;
  // Server-resolved (in src/app/page.tsx) from isStrategyAdmin ||
  // isStrategyReviewer. Client-side use is best-effort UX gating only
  // — /strategy-admin re-enforces the same gate server-side, so a
  // tampered client can't actually reach the admin surface.
  canSeeStrategyAdmin: boolean;
  // Server-resolved from isStrategyAdmin alone (Spec_Order_4 §4 puts
  // Knowledge Admin behind the same role gate as Strategy Admin but
  // not the reviewer gate — reviewer is a Strategy-only concept).
  canSeeKnowledgeAdmin: boolean;
  // Server-resolved from isStrategyAdmin alone (Spec_Order_5 §3:
  // Brand/Property/Sponsorship are admin-curated only; the resolver
  // never creates canonical Brand or Property rows).
  canSeeEntityAdmin: boolean;
  // Server-resolved from isStrategyAdmin alone (Spec_Order_6 §8 D6:
  // only admin-role users approve canonical people and relationships).
  canSeePeopleAdmin: boolean;
}

export default function DeepIntelApp({ userId, userName, userRole, canSeeStrategyAdmin, canSeeKnowledgeAdmin, canSeeEntityAdmin, canSeePeopleAdmin }: DeepIntelAppProps) {
  const [view, setView] = useState("briefing");

  const VIEWS = [
    { id: "briefing", label: "MY BRIEFING" },
    { id: "feed",     label: "TEAM FEED" },
    { id: "deals",    label: "DEAL OPS" },
    { id: "revenue",  label: "REVENUE ENGINE" },
    { id: "ambush",   label: "AMBUSH RADAR" },
    { id: "search",   label: "ASK" },
  ];

  return (
    <div className="min-h-screen">
      <header className="bg-stadium-bg/95 backdrop-blur-sm border-b border-stadium-border sticky top-0 z-10">
        <div className="absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-accent-blue/60 to-transparent"></div>
        <div className="max-w-7xl mx-auto px-6 py-3 flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-8">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-gradient-to-br from-accent-blue to-cyan-500 flex items-center justify-center font-display text-base text-stadium-bg shadow-[0_0_16px_rgba(0,180,216,0.4)]">DI</div>
              <div>
                <div className="font-display text-xl tracking-wider text-white leading-tight">DEEPINTEL</div>
                <div className="text-[9px] uppercase tracking-widest text-accent-gold leading-tight">SportsBiz · v0.1</div>
              </div>
            </div>
            <nav className="flex items-center gap-1">
              {VIEWS.map((v) => (
                <button key={v.id} onClick={() => setView(v.id)}
                  className={`relative px-3 py-1.5 rounded-lg font-display tracking-widest text-sm transition-colors ${view === v.id ? "text-white" : "text-stadium-muted hover:text-stadium-text"}`}>
                  {v.label}
                  {view === v.id && <span className="absolute -bottom-3 left-3 right-3 h-0.5 bg-accent-blue rounded-full shadow-[0_0_8px_rgba(0,180,216,0.6)]"></span>}
                </button>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3">
            {canSeeKnowledgeAdmin && (
              <a
                href="/knowledge-admin"
                className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
                title="Open the admin surface for the Knowledge Base corpus (admin role)"
              >
                Knowledge Admin
                <span aria-hidden="true">→</span>
              </a>
            )}
            {canSeeStrategyAdmin && (
              <a
                href="/strategy-admin"
                className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
                title="Open the admin surface for the canonical Strategy.md (admin / reviewer roles)"
              >
                Strategy Admin
                <span aria-hidden="true">→</span>
              </a>
            )}
            {canSeeEntityAdmin && (
              <a
                href="/entity-admin"
                className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
                title="Open the admin surface for Brand / Property / Sponsorship entities and the resolver review queue (admin role)"
              >
                Entity Admin
                <span aria-hidden="true">→</span>
              </a>
            )}
            {canSeePeopleAdmin && (
              <a
                href="/people-admin"
                className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
                title="Open the admin surface for people and relationship review (admin role)"
              >
                People Admin
                <span aria-hidden="true">→</span>
              </a>
            )}
            <UserBadge userId={userId} userName={userName} userRole={userRole} />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-6">
        <StalenessBanner />
        {view === "briefing" && <MyBriefing personaId={userId} />}
        {view === "feed"     && <TeamFeed />}
        {view === "deals"    && <DealOps />}
        {view === "revenue"  && <RevenueEngine />}
        {view === "ambush"   && <AmbushRadar />}
        {view === "search"   && <Search />}
      </main>

      <footer className="max-w-7xl mx-auto px-6 py-8 text-center text-[10px] uppercase tracking-widest text-stadium-muted">
        DeepIntel v0.1 · Free public data sources · Reasoning by Claude · Built on the Block Goose + MCP architecture
      </footer>
    </div>
  );
}
