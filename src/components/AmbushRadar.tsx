"use client";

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

type Grade = "weak" | "strong" | "strongest";
type ReviewState = "pending" | "confirmed" | "dismissed";

interface Provenance {
  channel: string;
  verified: boolean;
  note: string;
}

interface Signal {
  id: string;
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
}

interface Category {
  id: string;
  label: string;
  property: string;
  official: string;
  headlineNum: string;
  headlineText: string;
  bars: ScoreBar[];
  signals: Signal[];
  activation: Activation;
}

const CATEGORIES: Category[] = [
  {
    id: "payments",
    label: "PAYMENTS",
    property: "FIFA World Cup 2026",
    official: "Visa",
    headlineNum: "12.9%",
    headlineText:
      "share of voice captured by a single non-sponsor (SoFi), more than many actual sponsors",
    bars: [
      { label: "Visa, official, global exclusive rights", value: "Rights held", widthPct: 23, side: "official" },
      { label: "SoFi, non-sponsor", value: "12.9% share of voice", widthPct: 100, side: "ambusher" },
      { label: "PayPal, non-sponsor", value: "#1 engagement of all payment brands", widthPct: 84, side: "ambusher" },
    ],
    signals: [
      {
        id: "pay-mc",
        ambusher: "Mastercard",
        official: "Visa",
        grade: "strongest",
        confidence: 0.91,
        usageType: "Decentralized, country-by-country bank spend-race",
        assets: "Ultra-luxury 'attend the World Cup' travel packages, trophy imagery on partner-bank sites",
        geography: "MENA, LatAm, Saudi Arabia, deliberately not the US",
        platform: "Retail-bank co-marketing, digital, email",
        headline: "Mastercard drives World Cup spend-races through local banks without ever printing 'FIFA'",
        summary:
          "Acting as silent infrastructure and luxury-travel supplier behind local banks (Riad Bank in Saudi Arabia, and MENA / LatAm partners), Mastercard runs high-velocity spend-to-win campaigns tied to the World Cup while keeping its own materials IP-free.",
        reasoning:
          "This is the strongest ambush pattern: sustained, coordinated, and legally shielded. The same spend-to-win creative appears across multiple partner banks in multiple markets, all connecting Mastercard to the World Cup in fans' minds, while Mastercard's own materials never use a FIFA mark. The 'Priceless Surprises' fine print even excludes Bank of America Mastercard transactions to avoid conflict with Visa's official partner. Confusion about official-partner status is the intent, and it is achieved without IP infringement.",
        provenance: [
          { channel: "Riad Bank campaign site (Saudi Arabia)", verified: true, note: "Partner-bank owned page; spend-to-win race, trophy image shown" },
          { channel: "Mastercard 'Priceless Surprises' terms", verified: true, note: "Fine print excludes BofA-Mastercard transactions" },
          { channel: "Cross-market partner-bank pages (MENA / LatAm)", verified: true, note: "Same creative pattern, multiple banks" },
        ],
        corroboration: "Same creative across 4+ partner banks in 3+ markets, sustained over the campaign window. Not a single post.",
        calibration: "Confirmed pattern reinforces the 'decentralized bank spend-race' classifier for future payment-category monitoring.",
        reviewState: "confirmed",
      },
      {
        id: "pay-sofi",
        ambusher: "SoFi",
        official: "Visa",
        grade: "strong",
        confidence: 0.78,
        usageType: "Controversy plus influencer amplification",
        assets: "Stadium-debranding story, influencer coverage",
        geography: "US (Los Angeles)",
        platform: "News, social",
        headline: "SoFi captures 12.9% share of voice off a stadium-debranding controversy",
        summary:
          "A non-sponsor, SoFi captured 12.9% share of voice among non-official brands during the tournament window, off the controversy of its stadium being debranded for the event.",
        reasoning:
          "Graded strong, not strongest: the share-of-voice capture is real and corroborated across news and social, but it is event-driven (a single controversy) rather than a sustained, brand-orchestrated multi-market campaign. The signal is clearly brand-associated and newsworthy, so confidence is high, but the pattern is narrower than Mastercard's.",
        provenance: [
          { channel: "CARMA share-of-voice report", verified: true, note: "12.9% SoV among non-official brands" },
          { channel: "National sports-business press", verified: true, note: "Debranding widely covered" },
        ],
        corroboration: "Multiple independent outlets plus measured SoV. Corroborated, but single-event in origin.",
        calibration: "Tuned the classifier to weight measured SoV alongside campaign breadth, so event-driven spikes grade strong not strongest.",
        reviewState: "confirmed",
      },
      {
        id: "pay-paypal",
        ambusher: "PayPal",
        official: "Visa",
        grade: "strong",
        confidence: 0.72,
        usageType: "Platform-led and monetization-led social presence",
        assets: "Creator donations, payment options, ticket-price chatter",
        geography: "US-centric social",
        platform: "Social and influencer",
        headline: "PayPal posts the highest World Cup 2026 engagement of any payment brand, as a non-sponsor",
        summary:
          "PayPal led all payment brands in World Cup 2026 engagement without holding any official rights, through platform-native social presence and creator activity.",
        reasoning:
          "Graded strong: engagement leadership among payment brands is a meaningful mindshare signal, but the activity is organic and platform-native rather than a deceptive claim of official status. It belongs on the landscape as competitive pressure; it is not an accusation of infringement.",
        provenance: [
          { channel: "Engagement analytics (payment-brand set)", verified: true, note: "Highest engagement of category" },
          { channel: "PayPal verified social handles", verified: true, note: "Brand-owned posts" },
        ],
        corroboration: "Sustained engagement lead over the window across brand-owned channels.",
        calibration: "Flags the distinction between organic engagement pressure and status-confusion ambush for reviewer tuning.",
        reviewState: "pending",
      },
    ],
    activation: {
      headline: "Visa, Bank of America World Cup sweepstakes + cashless stadiums",
      assets:
        "Auto-entry on every qualifying BofA Visa purchase (Mar 20–Apr 20, 2026, no minimum, no registration), mail-in path; hospitality-package prizes. Visa-only acceptance in stadiums and fan zones.",
      landing:
        "Strong distribution and clean rights, but out-shouted: a non-sponsor took 12.9% of the conversation. Distribution is winning; share of voice is not.",
      quality: "diluted",
    },
  },
  {
    id: "apparel",
    label: "APPAREL",
    property: "FIFA World Cup",
    official: "Adidas",
    headlineNum: "30% vs 14%",
    headlineText:
      "Nike, a non-sponsor, took 30.2% of online buzz vs Adidas's 14.4% (Nielsen, 2010)",
    bars: [
      { label: "Adidas, official partner since 1970", value: "14.4% online buzz", widthPct: 48, side: "official" },
      { label: "Nike, non-sponsor", value: "30.2% online buzz", widthPct: 100, side: "ambusher" },
    ],
    signals: [
      {
        id: "app-nike",
        ambusher: "Nike",
        official: "Adidas",
        grade: "strongest",
        confidence: 0.88,
        usageType: "Athlete-led and culture-led creative, never touching FIFA or World Cup marks",
        assets: "Blockbuster films and star campaigns ('Write the Future' in 2010; a 2026 celebrity-and-stars ad)",
        geography: "Global, digital-first",
        platform: "YouTube, social, broadcast film, athlete channels",
        headline: "Nike out-buzzes official partner Adidas 2-to-1 with athlete films and no FIFA rights",
        summary:
          "Nike holds no World Cup rights and puts its logo nowhere near the pitch, yet wins the conversation: 30.2% vs 14.4% online buzz in 2010, and 70M+ vs ~7M ad views for 2026.",
        reasoning:
          "The archetypal strongest ambush. Nike never uses a FIFA or World Cup mark, so there is zero IP infringement, yet its timing, athlete roster, and cultural creative capture more World Cup mindshare than the brand that paid for official rights. This is the pure form of the pattern Steve wants measured: exclusivity bought, mindshare lost.",
        provenance: [
          { channel: "Nike verified YouTube / brand channels", verified: true, note: "'Write the Future', 2026 ad, brand-owned uploads" },
          { channel: "Nielsen online-buzz study (2010)", verified: true, note: "30.2% vs 14.4%" },
          { channel: "2026 ad view counts", verified: true, note: "70M+ vs ~7M" },
        ],
        corroboration: "Two independent tournaments, measured by third parties, same directional result. Highly corroborated.",
        calibration: "Anchors the 'athlete/culture creative, no marks' template as the strongest-grade exemplar for apparel.",
        reviewState: "confirmed",
      },
      {
        id: "app-puma",
        ambusher: "Puma",
        official: "Adidas",
        grade: "weak",
        confidence: 0.54,
        usageType: "National-team and athlete deals",
        assets: "Kit and boot sponsorships, player-level visibility",
        geography: "Global, team-dependent",
        platform: "On-pitch via team deals, athlete social",
        headline: "Puma rides national-team and athlete deals into World Cup visibility",
        summary:
          "A secondary apparel ambusher, Puma gains World Cup-adjacent visibility through national-team outfitting and athlete deals rather than any FIFA relationship.",
        reasoning:
          "Graded weak: the visibility is real but diffuse and largely legitimate (team-level sponsorships teams are free to sign). It belongs on the landscape for completeness and trend-watching, but it is not a status-confusion play and would not warrant a named-ambush flag on its own.",
        provenance: [
          { channel: "National-team kit deals (public)", verified: true, note: "Legitimate team sponsorships" },
          { channel: "Athlete social channels", verified: false, note: "Player-driven, not brand-orchestrated" },
        ],
        corroboration: "Diffuse; no single coordinated campaign. Logged as trend, not accusation.",
        calibration: "Keeps a low-grade floor so legitimate team deals are not over-flagged as ambush.",
        reviewState: "pending",
      },
    ],
    activation: {
      headline: "Adidas, match ball, referee kits, national-team outfitting",
      assets:
        "Category-exclusive apparel and match-ball rights; roughly $351M for the 2010 and 2014 tournaments.",
      landing:
        "Owns the pitch but not the feed. Adidas's assets are on every field, yet a non-sponsor takes double the online buzz. The gap is creative and cultural, not rights.",
      quality: "at_risk",
    },
  },
  {
    id: "beer",
    label: "BEER",
    property: "FIFA World Cup",
    official: "Budweiser",
    headlineNum: "+558%",
    headlineText:
      "Bavaria, a non-sponsor, beat official sponsor Budweiser in peak buzz by 558% off one stadium stunt",
    bars: [
      { label: "Budweiser, official beer since 1986", value: "Official rights held", widthPct: 16, side: "official" },
      { label: "Bavaria, non-sponsor", value: "+558% peak buzz · +371% across tournament", widthPct: 97, side: "ambusher" },
    ],
    signals: [
      {
        id: "beer-bavaria",
        ambusher: "Bavaria",
        official: "Budweiser",
        grade: "strongest",
        confidence: 0.85,
        usageType: "Guerrilla, experiential stadium stunts",
        assets: "The orange 'Dutch Dress' worn by 36 women at the 2010 Holland match; orange lederhosen at 2006",
        geography: "In-stadium at Netherlands matches, amplified globally online",
        platform: "Live-event guerrilla plus PR and the blogosphere",
        headline: "Bavaria's orange-dress stunt beats official sponsor Budweiser by 558% in peak buzz",
        summary:
          "Dutch brewery Bavaria, a non-sponsor, out-buzzed official beer sponsor Budweiser by 558% at peak (371% across the tournament) off a single in-stadium stunt, and FIFA filed a civil case in response.",
        reasoning:
          "Strongest-grade, and a useful edge case: the buzz advantage is enormous and clearly brand-orchestrated (the dress ships free with Bavaria packs in Holland), so it is a textbook ambush. It also shows the enforcement dimension the product serves, FIFA's civil case is the downstream action a property takes once the signal is confirmed.",
        provenance: [
          { channel: "In-stadium event footage (2010 NL match)", verified: true, note: "36 women in branded orange dresses" },
          { channel: "Bavaria retail packs (Holland)", verified: true, note: "Dress ships free with packs, brand-orchestrated" },
          { channel: "FIFA civil filing", verified: true, note: "Enforcement response on record" },
        ],
        corroboration: "Physical stunt + retail tie-in + legal record + global press. Very strongly corroborated.",
        calibration: "Confirms guerrilla-stunt template and links confirmed ambush to a property enforcement action.",
        reviewState: "confirmed",
      },
    ],
    activation: {
      headline: "Budweiser, official beer category of the men's World Cup",
      assets: "Category exclusivity held continuously since 1986.",
      landing:
        "Longest-held rights in the set, yet the most lopsided loss of voice. A single guerrilla stunt erased decades of category ownership in the conversation. The strongest case for real-time monitoring.",
      quality: "at_risk",
    },
  },
];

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
      <div className="flex items-center gap-2 flex-wrap mb-2">
        <GradeBadge grade={signal.grade} />
        <ReviewBadge state={signal.reviewState} />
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

function SignalDrawer({ signal, onClose }: { signal: Signal; onClose: () => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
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
            <GradeBadge grade={signal.grade} />
            <ReviewBadge state={signal.reviewState} />
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
          >
            Close
          </button>
        </div>

        <h2 id={titleId} className="font-display text-2xl tracking-wide text-white mt-4 leading-tight">{signal.headline}</h2>
        <div className="text-sm text-stadium-muted mt-1">
          <span className="text-rose-300 font-semibold">{signal.ambusher}</span> ambushing <span className="text-accent-blue font-semibold">{signal.official}</span>
        </div>

        <div className="mt-4"><ConfidenceMeter value={signal.confidence} /></div>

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
          <div className="flex items-center gap-2">
            <span className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 bg-emerald-500/10">
              Confirm ambush
            </span>
            <span className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted">
              Dismiss
            </span>
            <span className="text-[9px] uppercase tracking-widest text-stadium-muted italic ml-1">demo, actions wired to the review store next</span>
          </div>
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
      <div className="bg-stadium-bg/60 border-l-2 border-accent-blue rounded-r-lg p-3">
        <div className="text-[10px] font-display tracking-widest text-accent-blue mb-1">IS THE OFFICIAL SPONSOR LANDING?</div>
        <div className="text-sm text-white leading-relaxed">{activation.landing}</div>
      </div>
    </div>
  );
}

export default function AmbushRadar() {
  const [activeCat, setActiveCat] = useState(CATEGORIES[0].id);
  const [openSignalId, setOpenSignalId] = useState<string | null>(null);

  const category = CATEGORIES.find((c) => c.id === activeCat) || CATEGORIES[0];
  const openSignal = openSignalId
    ? category.signals.find((s) => s.id === openSignalId) || null
    : null;

  const pendingCount = category.signals.filter((s) => s.reviewState === "pending").length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="relative bg-gradient-to-br from-stadium-panel via-stadium-bg to-stadium-bg border border-rose-500/30 rounded-2xl p-6 overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-rose-500 to-transparent"></div>
        <div className="absolute -right-16 -top-16 w-64 h-64 bg-rose-500/10 rounded-full blur-3xl"></div>
        <div className="relative">
          <div className="text-[10px] font-display tracking-widest text-accent-gold mb-2">COMPETITOR & AMBUSH RADAR · SEEDED DEMO</div>
          <h1 className="font-display text-4xl tracking-wide text-white mb-3">WHO IS OUT-SHOUTING THE SPONSOR?</h1>
          <p className="text-stadium-text/80 leading-relaxed max-w-3xl">
            The outward mirror of the DeepIntel framework: the same source agents, entity graph, rights layer, and review-gated classifier, pointed at the competitor problem. Monitor how non-sponsors exploit a property in real time, measure the mindshare they steal, and separate brand-led ambush from organic content before anything is named.
          </p>
        </div>
      </div>

      {/* Category selector */}
      <div className="flex items-center gap-2 flex-wrap">
        {CATEGORIES.map((c) => (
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

      {/* Scorecard */}
      <Scorecard category={category} />

      {/* Competitor Landscape */}
      <div>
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

      {/* Activation Quality */}
      <ActivationPanel activation={category.activation} />

      {/* False-positive guard footer */}
      <div className="bg-stadium-bg border border-stadium-border rounded-2xl p-5">
        <div className="text-[10px] font-display tracking-widest text-accent-gold mb-2">THE FALSE-POSITIVE GUARD</div>
        <p className="text-sm text-stadium-text/80 leading-relaxed">
          Provenance (trace to verified brand channels) plus corroboration (a pattern, not one viral post) plus a human gate before any named accusation, plus calibration over time. Brand-led ambush is separated from organic user content and AI-generated fakes. It is the same governance discipline the approval workflow already uses for creative, applied to competitor monitoring.
        </p>
      </div>

      {openSignal && <SignalDrawer signal={openSignal} onClose={() => setOpenSignalId(null)} />}
    </div>
  );
}
