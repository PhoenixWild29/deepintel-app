"use client";

/* eslint-disable @next/next/no-img-element -- captured source domains cannot use a fixed Next image allowlist. */

// Ambush Radar tab, v0 seeded demo surface.
//
// This is the outward, competitor-facing mirror of DeepIntel's framework:
// point the source agents + entity graph + rights layer + classifier at
// the ambush-marketing problem and surface it inside the app. Steve's asks
// from the 7/14 session map 1:1 onto the four panels here:
//   1. Mindshare Scorecard  , the value metric (SoV / buzz stolen by a non-sponsor)
//   2. Competitor Landscape  , the sourcing-agent feed (who is encroaching, where, how)
//   3. Ambush Signal detail  , the false-positive answer (provenance, corroboration,
//                               confidence, human gate, calibration)
//   4. Activation Quality    , the inward mirror (is the official sponsor landing?)
//
// v0 is seeded with the real researched numbers for the three locked
// case-study brands (Visa, Adidas, Anheuser-Busch InBev). The shapes here
// are the same ones a live source-agent pipeline would populate, so this
// surface wires to real feeds without a UI rewrite.

import { useEffect, useRef, useState } from "react";
import { AmbushTourPlayer } from "@/components/AmbushTourPlayer";
import { AmbushMarketMap, type AmbushMarketMapData } from "@/components/AmbushMarketMap";
import { RiskFactorPanel } from "@/components/RiskFactorPanel";
import type { RiskFactor } from "@/lib/ambush-risk";

type Grade = "weak" | "strong" | "strongest";
type ReviewState = "pending" | "confirmed" | "dismissed";

interface Provenance {
  channel: string;
  verified: boolean;
  note: string;
}

interface MediaAsset {
  kind: "image" | "video" | "page" | "other";
  url: string;
  caption: string;
  source_channel: string;
  verified: boolean;
  captured_at: string;
}

interface RightsAssessment {
  strength: Grade;
  reasoning: string;
  conflictCategory: string | null;
  conflictingSponsorshipId: string | null;
  reviewedAt: string;
}

interface Signal {
  id: string;
  recordId: string;
  ambusher: string;
  official: string;
  grade: Grade;
  confidence: number; // 0..1
  usageType: string;
  assets: string;
  geography: string;
  platform: string;
  headline: string;
  summary: string;
  reasoning: string;
  provenance: Provenance[];
  corroboration: string;
  calibration: string;
  reviewState: ReviewState;
  media_assets: MediaAsset[];
  rightsAssessment: RightsAssessment | null;
}

interface ScoreBar {
  label: string;
  value: string; // the real metric, shown as the bar's label
  widthPct: number; // visual weight (mirrors the approved static scoreboard)
  side: "official" | "ambusher";
}

interface Activation {
  headline: string;
  assets: string;
  landing: string;
  quality: "strong" | "diluted" | "at_risk";
  integration_score?: number | null;
  placement_count?: number | null;
  reading_date?: string;
}

interface Attribution {
  pct_correct: number;
  territory: string;
  method: "survey" | "inferred";
  reading_date: string;
  sample_size: number | null;
}

interface Category {
  id: string;
  label: string;
  property: string;
  official: string;
  headlineNum: string;
  headlineText: string;
  bars: ScoreBar[];
  attribution: Attribution | null;
  markets?: AmbushMarketMapData;
  signals: Signal[];
  activation: Activation;
}

interface LandscapeCategory {
  category: { id: string };
  risk_factor: RiskFactor;
  watchlist: Array<{ active: boolean }>;
}

interface RiskContext {
  riskFactor: RiskFactor;
  watchlist: Array<{ active: boolean }>;
}

function commercialCopy(value: string): string {
  return value
    .replace(/\bno IP infringement\b/gi, "no protected-IP use")
    .replace(/\bIP infringements?\b/gi, "protected-IP use")
    .replace(/\binfringements?\b/gi, "protected-IP use")
    .replace(/\billegal\b/gi, "unapproved")
    .replace(/\bviolations?\b/gi, "commercial conflicts");
}

function safePublicCategory(category: Category): Category {
  return {
    ...category,
    signals: category.signals.map((signal) => ({
      ...signal,
      usageType: commercialCopy(signal.usageType),
      assets: commercialCopy(signal.assets),
      geography: commercialCopy(signal.geography),
      platform: commercialCopy(signal.platform),
      headline: commercialCopy(signal.headline),
      summary: commercialCopy(signal.summary),
      reasoning: commercialCopy(signal.reasoning),
      provenance: signal.provenance.map((entry) => ({
        ...entry,
        channel: commercialCopy(entry.channel),
        note: commercialCopy(entry.note),
      })),
      corroboration: commercialCopy(signal.corroboration),
      calibration: commercialCopy(signal.calibration),
      rightsAssessment: signal.rightsAssessment ? {
        ...signal.rightsAssessment,
        reasoning: commercialCopy(signal.rightsAssessment.reasoning),
      } : null,
    })),
  };
}

const GRADE: Record<Grade, { label: string; chip: string; dot: string }> = {
  weak: {
    label: "WEAK SIGNAL",
    chip: "bg-slate-500/10 text-slate-300 border-slate-500/30",
    dot: "bg-slate-400",
  },
  strong: {
    label: "STRONG SIGNAL",
    chip: "bg-amber-500/10 text-accent-gold border-amber-500/30",
    dot: "bg-amber-400",
  },
  strongest: {
    label: "STRONGEST SIGNAL",
    chip: "bg-rose-500/10 text-rose-300 border-rose-500/30",
    dot: "bg-rose-500",
  },
};

const REVIEW: Record<ReviewState, { label: string; chip: string }> = {
  pending: { label: "AWAITING HUMAN REVIEW", chip: "bg-cyan-500/10 text-cyan-300 border-cyan-500/30" },
  confirmed: { label: "HUMAN-CONFIRMED", chip: "bg-emerald-500/10 text-emerald-300 border-emerald-500/40" },
  dismissed: { label: "DISMISSED BY REVIEWER", chip: "bg-stadium-bg/60 text-stadium-muted border-stadium-border" },
};

function GradeBadge({ grade }: { grade: Grade }) {
  const g = GRADE[grade];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${g.chip}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${g.dot} mr-1.5`}></span>
      {g.label}
    </span>
  );
}

function ReviewBadge({ state }: { state: ReviewState }) {
  const r = REVIEW[state];
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${r.chip}`}>
      {state === "confirmed" && <span className="mr-1">✓</span>}
      {r.label}
    </span>
  );
}

function SignalAxes({ signal }: { signal: Signal }) {
  const rights = signal.rightsAssessment;
  return (
    <div data-testid={`signal-axes-${signal.id}`} className="grid gap-2 sm:grid-cols-2">
      <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-2">
        <div className="mb-1 text-[9px] font-display tracking-widest text-rose-300">
          CONFUSION / TIMING
        </div>
        <GradeBadge grade={signal.grade} />
      </div>
      <div className="rounded-lg border border-accent-blue/30 bg-accent-blue/5 p-2">
        <div className="mb-1 text-[9px] font-display tracking-widest text-accent-blue">
          RIGHTS CONFLICT
        </div>
        {rights ? (
          <>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-white">
              {rights.strength}
            </span>
            <p className="mt-1 text-[10px] leading-relaxed text-stadium-text/65">
              {rights.reasoning}
            </p>
          </>
        ) : (
          <span className="text-[10px] uppercase tracking-wider text-stadium-muted">
            No confirmed assessment
          </span>
        )}
      </div>
    </div>
  );
}

function ConfidenceMeter({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <span className="inline-flex items-center gap-2">
      <span className="w-24 h-1.5 rounded-full bg-stadium-bg border border-stadium-border overflow-hidden">
        <span className="block h-full bg-accent-blue" style={{ width: `${pct}%` }}></span>
      </span>
      <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">{pct}% conf.</span>
    </span>
  );
}

function Scorecard({ category }: { category: Category }) {
  return (
    <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-1 h-6 bg-accent-gold rounded-full"></div>
        <h2 className="font-display text-xl tracking-widest text-white">MINDSHARE SCORECARD</h2>
      </div>
      {category.attribution ? (
        <div className="mb-5 rounded-xl border border-accent-blue/40 bg-stadium-bg/60 p-4">
          <div className="text-[10px] font-display tracking-widest text-accent-blue">ATTRIBUTION (SURVEY)</div>
          <div className="mt-1 flex items-baseline gap-3">
            <span className="font-display text-5xl tracking-wide text-accent-blue">{category.attribution.pct_correct}%</span>
            <span className="text-sm text-stadium-text/80">of fans correctly identify the official partner</span>
          </div>
          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-stadium-panel">
            <div className="h-full rounded-full bg-accent-blue" style={{ width: `${category.attribution.pct_correct}%` }} />
          </div>
          <div className="mt-2 text-[10px] text-stadium-muted">
            {category.attribution.method}, {category.attribution.territory}, {category.attribution.reading_date}
            {category.attribution.sample_size ? `, n=${category.attribution.sample_size}` : ""}
          </div>
        </div>
      ) : (
        <p className="mb-4 text-xs text-stadium-muted">No survey attribution reading yet for this category.</p>
      )}
      {category.attribution && (
        <div className="mb-2 text-[10px] font-display tracking-widest text-stadium-muted">SHARE OF VOICE (LIVE PROXY)</div>
      )}
      <div className="flex items-baseline gap-3 mb-1">
        <span className="font-display text-5xl tracking-wide text-rose-400">{category.headlineNum}</span>
        <span className="text-sm text-stadium-text/80 leading-snug">{category.headlineText}</span>
      </div>
      <div className="mt-5 space-y-4">
        {category.bars.map((b) => (
          <div key={b.label}>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-stadium-text">{b.label}</span>
              <span className={`text-xs font-semibold ${b.side === "ambusher" ? "text-rose-300" : "text-accent-blue"}`}>{b.value}</span>
            </div>
            <div className="h-5 rounded-md bg-stadium-bg border border-stadium-border overflow-hidden">
              <div
                className={`h-full rounded-md ${b.side === "ambusher" ? "bg-gradient-to-r from-rose-500/70 to-rose-400" : "bg-gradient-to-r from-accent-blue/70 to-accent-blue"}`}
                style={{ width: `${b.widthPct}%` }}
              ></div>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 flex items-center gap-4 text-[10px] uppercase tracking-wider text-stadium-muted">
        <span className="inline-flex items-center"><span className="w-2.5 h-2.5 rounded-sm bg-accent-blue mr-1.5"></span>Official sponsor (paid)</span>
        <span className="inline-flex items-center"><span className="w-2.5 h-2.5 rounded-sm bg-rose-400 mr-1.5"></span>Ambusher (non-sponsor)</span>
      </div>
      <p className="mt-4 text-xs text-stadium-text/60 italic">
        The number the product produces: how much mindshare a non-sponsor stole from the brand that paid for exclusivity.
      </p>
    </div>
  );
}

function SignalCard({ signal, onOpen }: { signal: Signal; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="w-full text-left bg-stadium-panel border border-stadium-border rounded-xl p-4 hover:bg-stadium-panelHover hover:border-accent-blue/40 transition-all"
    >
      <SignalAxes signal={signal} />
      <div className="mt-2 flex items-center gap-2 flex-wrap mb-2">
        <ReviewBadge state={signal.reviewState} />
        {signal.media_assets.some((asset) => asset.kind === "image") && (
          <span className="inline-flex items-center rounded border border-accent-blue/40 bg-accent-blue/10 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-accent-blue">
            CREATIVE CAPTURED
          </span>
        )}
        <span className="text-xs text-stadium-muted">·</span>
        <span className="text-xs text-stadium-muted">
          <span className="text-rose-300 font-semibold">{signal.ambusher}</span> vs <span className="text-accent-blue font-semibold">{signal.official}</span>
        </span>
      </div>
      <h3 className="font-semibold text-white leading-snug mb-1.5">{signal.headline}</h3>
      <p className="text-sm text-stadium-text/80 leading-relaxed mb-3">{signal.summary}</p>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mb-3">
        <Field label="Usage type" value={signal.usageType} />
        <Field label="Geography" value={signal.geography} />
        <Field label="Assets" value={signal.assets} />
        <Field label="Platform" value={signal.platform} />
      </div>
      <div className="flex items-center justify-between pt-3 border-t border-stadium-border">
        <ConfidenceMeter value={signal.confidence} />
        <span className="text-[10px] uppercase tracking-wider text-accent-blue">Open signal detail →</span>
      </div>
    </button>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[9px] uppercase tracking-widest text-stadium-muted mb-0.5">{label}</div>
      <div className="text-xs text-stadium-text/90 leading-snug">{value}</div>
    </div>
  );
}

function SignalDrawer({
  signal,
  onClose,
  onReview,
  reviewing,
}: {
  signal: Signal;
  onClose: () => void;
  onReview: (
    signalId: string,
    action: "confirm" | "dismiss"
  ) => Promise<void>;
  reviewing: boolean;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const titleId = `ambush-signal-${signal.id}`;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;

    const focusables = () =>
      panelRef.current
        ? Array.from(
            panelRef.current.querySelectorAll<HTMLElement>(
              'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
            )
          )
        : [];

    // Move initial focus into the dialog.
    focusables()[0]?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === "Tab") {
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      // Restore focus to the element that opened the dialog.
      previouslyFocused?.focus?.();
    };
  }, []);

  useEffect(() => {
    if (signal.reviewState !== "pending") {
      closeButtonRef.current?.focus();
    }
  }, [signal.reviewState]);

  return (
    <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm flex items-start justify-end" onClick={onClose}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-stadium-panel border-l border-stadium-border w-full max-w-xl h-full overflow-y-auto p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <ReviewBadge state={signal.reviewState} />
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
          >
            Close
          </button>
        </div>

        <div className="mt-4"><SignalAxes signal={signal} /></div>

        <h2 id={titleId} className="font-display text-2xl tracking-wide text-white mt-4 leading-tight">{signal.headline}</h2>
        <div className="text-sm text-stadium-muted mt-1">
          <span className="text-rose-300 font-semibold">{signal.ambusher}</span> ambushing <span className="text-accent-blue font-semibold">{signal.official}</span>
        </div>

        <div className="mt-4"><ConfidenceMeter value={signal.confidence} /></div>

        {signal.media_assets.length > 0 && (
          <Section title="Captured creative">
            <div className="space-y-3">
              {signal.media_assets.map((asset) =>
                asset.kind === "image" ? (
                  <img
                    key={asset.url}
                    src={asset.url}
                    alt={asset.caption || signal.headline}
                    loading="lazy"
                    className="max-h-64 w-full rounded-lg border border-stadium-border object-cover"
                  />
                ) : (
                  <a
                    key={asset.url}
                    href={asset.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-2 rounded-lg border border-stadium-border bg-stadium-bg/50 p-3 text-xs text-accent-blue hover:border-accent-blue/50"
                  >
                    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[9px] font-semibold tracking-wider ${
                      asset.verified
                        ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/40"
                        : "bg-amber-500/10 text-accent-gold border-amber-500/30"
                    }`}>
                      {asset.verified ? "VERIFIED" : "UNVERIFIED"}
                    </span>
                    <span>{asset.kind.toUpperCase()} · {asset.source_channel || asset.url}</span>
                  </a>
                )
              )}
            </div>
          </Section>
        )}

        <Section title="Why this graded this way">
          <p className="text-sm text-stadium-text/85 leading-relaxed">{signal.reasoning}</p>
        </Section>

        <Section title="Provenance trail">
          <div className="space-y-2">
            {signal.provenance.map((p, i) => (
              <div key={i} className="flex items-start gap-2 bg-stadium-bg/50 border border-stadium-border rounded-lg p-3">
                <span
                  className={`mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-semibold tracking-wider border ${
                    p.verified
                      ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/40"
                      : "bg-amber-500/10 text-accent-gold border-amber-500/30"
                  }`}
                >
                  {p.verified ? "VERIFIED" : "UNVERIFIED"}
                </span>
                <div>
                  <div className="text-xs text-white font-medium">{p.channel}</div>
                  <div className="text-[11px] text-stadium-text/70 italic">{p.note}</div>
                </div>
              </div>
            ))}
          </div>
        </Section>

        <Section title="Corroboration">
          <p className="text-sm text-stadium-text/85 leading-relaxed">{signal.corroboration}</p>
        </Section>

        <Section title="Calibration">
          <p className="text-sm text-stadium-text/85 leading-relaxed">{signal.calibration}</p>
        </Section>

        <div className="mt-6 pt-4 border-t border-stadium-border">
          <div className="text-[10px] font-display tracking-widest text-accent-blue mb-2">HUMAN GATE</div>
          <p className="text-xs text-stadium-text/70 mb-3">
            Nothing is published as a named accusation without a person signing off. This is the same review gate the approval workflow already uses.
          </p>
          {signal.reviewState === "pending" ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={reviewing}
                onClick={() => void onReview(signal.recordId, "confirm")}
                className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Confirm ambush
              </button>
              <button
                type="button"
                disabled={reviewing}
                onClick={() => void onReview(signal.recordId, "dismiss")}
                className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Dismiss
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2" aria-live="polite">
              <ReviewBadge state={signal.reviewState} />
              <span className="text-xs text-stadium-text/70">
                Review recorded.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5">
      <div className="text-[10px] font-display tracking-widest text-accent-blue mb-2">{title.toUpperCase()}</div>
      {children}
    </div>
  );
}

function ActivationPanel({ activation }: { activation: Activation }) {
  const tone =
    activation.quality === "strong"
      ? { label: "LANDING WELL", chip: "bg-emerald-500/10 text-emerald-300 border-emerald-500/40" }
      : activation.quality === "diluted"
      ? { label: "VOICE DILUTED", chip: "bg-amber-500/10 text-accent-gold border-amber-500/30" }
      : { label: "AT RISK", chip: "bg-rose-500/10 text-rose-300 border-rose-500/30" };
  return (
    <div className="bg-stadium-panel rounded-2xl border border-stadium-border p-5">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
        <h2 className="font-display text-xl tracking-widest text-white">ACTIVATION QUALITY</h2>
        <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold tracking-wider border ${tone.chip}`}>{tone.label}</span>
      </div>
      <h3 className="font-semibold text-white mb-1.5">{activation.headline}</h3>
      <p className="text-sm text-stadium-text/80 leading-relaxed mb-3">{activation.assets}</p>
      {(activation.integration_score != null || activation.placement_count != null) && (
        <div className="mb-4 grid gap-3 sm:grid-cols-2">
          {activation.integration_score != null && (
            <div className="rounded-lg border border-stadium-border bg-stadium-bg/50 p-3">
              <div className="flex items-center justify-between text-[10px] font-display tracking-widest">
                <span className="text-stadium-muted">INTEGRATION SCORE</span>
                <span className="text-accent-blue">{activation.integration_score}/100</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stadium-panel">
                <div role="progressbar" aria-label="Integration score"
                  aria-valuemin={0} aria-valuemax={100} aria-valuenow={activation.integration_score}
                  className="h-full rounded-full bg-accent-blue"
                  style={{ width: `${activation.integration_score}%` }} />
              </div>
            </div>
          )}
          {activation.placement_count != null && (
            <div className="rounded-lg border border-stadium-border bg-stadium-bg/50 p-3">
              <div className="text-[10px] font-display tracking-widest text-stadium-muted">OBSERVED PLACEMENTS</div>
              <div className="mt-1 font-mono text-xl text-accent-gold">{activation.placement_count}</div>
            </div>
          )}
        </div>
      )}
      <div className="bg-stadium-bg/60 border-l-2 border-accent-blue rounded-r-lg p-3">
        <div className="text-[10px] font-display tracking-widest text-accent-blue mb-1">IS THE OFFICIAL SPONSOR LANDING?</div>
        <div className="text-sm text-white leading-relaxed">{activation.landing}</div>
      </div>
    </div>
  );
}

export default function AmbushRadar() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [landscapeByCategory, setLandscapeByCategory] = useState<
    Record<string, RiskContext>
  >({});
  const [loading, setLoading] = useState(true);
  const [activeCat, setActiveCat] = useState<string | null>(null);
  const [openSignalId, setOpenSignalId] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);

  const handleReview = async (
    signalId: string,
    action: "confirm" | "dismiss"
  ) => {
    setReviewing(true);
    try {
      const res = await fetch(`/api/ambush/signals/${signalId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        const newState: ReviewState =
          action === "confirm" ? "confirmed" : "dismissed";
        setCategories((prev) =>
          prev.map((c) => ({
            ...c,
            signals: c.signals.map((s) =>
              s.recordId === signalId ? { ...s, reviewState: newState } : s
            ),
          }))
        );
      }
    } finally {
      setReviewing(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const signalsRequest = fetch("/api/ambush/signals").then((r) => r.json());
    const landscapeRequest = fetch("/api/ambush/landscape")
      .then((r) => {
        if (!r.ok) throw new Error("Landscape unavailable");
        return r.json();
      })
      .catch(() => null);

    Promise.all([signalsRequest, landscapeRequest])
      .then(([signalsJson, landscapeJson]) => {
        if (cancelled) return;
        const cats: Category[] = Array.isArray(signalsJson.categories)
          ? signalsJson.categories.map((entry: Category) => safePublicCategory(entry))
          : [];
        const landscapeCategories: LandscapeCategory[] = Array.isArray(
          landscapeJson?.categories
        )
          ? landscapeJson.categories
          : [];
        const nextRiskByCategory: Record<string, RiskContext> = {};
        for (const entry of landscapeCategories) {
          if (!entry?.category?.id || !entry.risk_factor) continue;
          nextRiskByCategory[entry.category.id] = {
            riskFactor: entry.risk_factor,
            watchlist: Array.isArray(entry.watchlist) ? entry.watchlist : [],
          };
        }
        setCategories(cats);
        setLandscapeByCategory(nextRiskByCategory);
        setActiveCat(cats[0]?.id ?? null);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const category =
    categories.find((c) => c.id === activeCat) || categories[0] || null;

  if (loading) {
    return (
      <div className="flex min-h-[320px] items-center justify-center text-sm text-stadium-muted">
        Loading ambush radar…
      </div>
    );
  }

  if (!category) {
    return (
      <div className="flex min-h-[320px] items-center justify-center text-sm text-stadium-muted">
        No ambush signals yet.
      </div>
    );
  }

  const openSignal = openSignalId
    ? category.signals.find((s) => s.id === openSignalId) || null
    : null;

  const pendingCount = category.signals.filter(
    (s) => s.reviewState === "pending"
  ).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div id="ambush-tour-header" className="relative bg-gradient-to-br from-stadium-panel via-stadium-bg to-stadium-bg border border-rose-500/30 rounded-2xl p-6 overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-500 to-transparent"></div>
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-rose-500/10 rounded-full blur-3xl"></div>
        <div className="relative">
          <button
            type="button"
            onClick={() => setTourOpen(true)}
            className="mb-4 rounded-lg border border-accent-gold/60 bg-accent-gold/10 px-4 py-2 text-[11px] font-display tracking-widest text-accent-gold hover:bg-accent-gold/20"
          >
            GUIDED TOUR
          </button>
          <div className="text-[10px] font-display tracking-widest text-accent-gold mb-2">COMPETITOR & AMBUSH RADAR · LIVE PIPELINE + SEEDED CASE STUDIES</div>
          <h1 className="font-display text-4xl tracking-wide text-white mb-3">WHO IS OUT-SHOUTING THE SPONSOR?</h1>
          <p className="text-stadium-text/80 leading-relaxed max-w-3xl">
            The outward mirror of the DeepIntel framework: the same source agents, entity graph, rights layer, and review-gated classifier, pointed at the competitor problem. Monitor how non-sponsors exploit a property in real time, measure the mindshare they steal, and separate brand-led ambush from organic content before anything is named.
          </p>
        </div>
      </div>

      {/* Category selector */}
      <div id="ambush-tour-categories" className="flex items-center gap-2 flex-wrap">
        {categories.map((c) => (
          <button
            key={c.id}
            aria-label={`${c.label}: ${c.official} versus the field`}
            aria-pressed={activeCat === c.id}
            onClick={() => {
              setActiveCat(c.id);
              setOpenSignalId(null);
            }}
            className={`text-[11px] uppercase tracking-widest font-display px-4 py-2 rounded-lg border transition-all ${
              activeCat === c.id
                ? "bg-accent-blue text-stadium-bg border-accent-blue shadow-[0_0_12px_rgba(0,180,216,0.4)]"
                : "bg-stadium-bg text-stadium-muted border-stadium-border hover:border-accent-blue/50 hover:text-accent-blue"
            }`}
          >
            {c.label}
            <span className="ml-2 opacity-70 normal-case tracking-normal">{c.official} vs field</span>
          </button>
        ))}
      </div>

      {landscapeByCategory[category.id] && (
        <div id="ambush-tour-risk-factor">
          <RiskFactorPanel
            riskFactor={landscapeByCategory[category.id].riskFactor}
            watchlistCount={landscapeByCategory[category.id].watchlist.filter(
              (row) => row.active
            ).length}
          />
        </div>
      )}

      {/* Scorecard */}
      <div id="ambush-tour-scorecard">
        <Scorecard category={category} />
      </div>

      {/* Competitor Landscape */}
      <div id="ambush-tour-landscape">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-1 h-6 bg-rose-500 rounded-full"></div>
            <h2 className="font-display text-xl tracking-widest text-white">COMPETITOR LANDSCAPE</h2>
          </div>
          <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
            {category.signals.length} signals · {pendingCount} awaiting review
          </span>
        </div>
        <p className="text-xs text-stadium-text/60 mb-4">
          The sourcing-agent feed for {category.property}: who is encroaching on {category.official}&apos;s category, where, and how. Click a signal to see its provenance, confidence, and the human gate.
        </p>
        <div className="space-y-3">
          {category.signals.map((s) => (
            <SignalCard key={s.id} signal={s} onOpen={() => setOpenSignalId(s.id)} />
          ))}
        </div>
      </div>

      <AmbushMarketMap markets={category.markets} />

      <div id="ambush-tour-activation" className="space-y-6">
        {/* Activation Quality */}
        <ActivationPanel activation={category.activation} />

        {/* False-positive guard footer */}
        <div className="bg-stadium-bg border border-stadium-border rounded-2xl p-5">
          <div className="text-[10px] font-display tracking-widest text-accent-gold mb-2">THE FALSE-POSITIVE GUARD</div>
          <p className="text-sm text-stadium-text/80 leading-relaxed">
            Provenance (trace to verified brand channels) plus corroboration (a pattern, not one viral post) plus a human gate before any named accusation, plus calibration over time. Brand-led ambush is separated from organic user content and AI-generated fakes. It is the same governance discipline the approval workflow already uses for creative, applied to competitor monitoring.
          </p>
        </div>
      </div>

      {tourOpen && (
        <AmbushTourPlayer
          onClose={() => setTourOpen(false)}
          onStepStart={(stepId) => {
            if (stepId === "risk-factor") setActiveCat("beer");
          }}
        />
      )}

      {openSignal && (
        <SignalDrawer
          signal={openSignal}
          onClose={() => setOpenSignalId(null)}
          onReview={handleReview}
          reviewing={reviewing}
        />
      )}
    </div>
  );
}
