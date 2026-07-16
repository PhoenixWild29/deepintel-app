import type { RiskFactor } from "@/lib/ambush-risk";

interface RiskFactorPanelProps {
  riskFactor?: RiskFactor;
  watchlistCount: number;
}

const STRATA_ORDER = ["super", "strong", "mid", "small", "boutique"] as const;

const LEVEL_STYLES: Record<
  RiskFactor["level"],
  { chip: string; score: string; fill: string }
> = {
  LOW: {
    chip: "bg-emerald-500/10 text-emerald-300 border-emerald-500/40",
    score: "text-emerald-300",
    fill: "bg-gradient-to-r from-emerald-500/70 to-emerald-400",
  },
  MODERATE: {
    chip: "bg-amber-500/10 text-accent-gold border-amber-500/30",
    score: "text-accent-gold",
    fill: "bg-gradient-to-r from-amber-500/70 to-amber-400",
  },
  HIGH: {
    chip: "bg-rose-500/10 text-rose-300 border-rose-500/30",
    score: "text-rose-300",
    fill: "bg-gradient-to-r from-rose-500/70 to-rose-400",
  },
};

function formatMetric(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function RiskFactorPanel({
  riskFactor,
  watchlistCount,
}: RiskFactorPanelProps) {
  const hasMappedField = Boolean(riskFactor && watchlistCount > 0);

  return (
    <section
      aria-labelledby="ambush-risk-factor-title"
      className="bg-stadium-panel rounded-2xl border border-stadium-border p-5"
    >
      <div className="flex items-center gap-3">
        <div className="w-1 h-6 bg-accent-blue rounded-full"></div>
        <h2
          id="ambush-risk-factor-title"
          className="font-display text-xl tracking-widest text-white"
        >
          RISK FACTOR
        </h2>
      </div>
      <p className="mt-2 text-xs text-stadium-text/60">
        Anticipated competitive saturation of this category, weighted by brand
        strata.
      </p>

      {!hasMappedField || !riskFactor ? (
        <p className="mt-5 text-sm text-stadium-muted">
          Competitor field not yet mapped for this category. Risk Factor
          activates when the watchlist is seeded.
        </p>
      ) : (
        <>
          <div className="mt-5 flex items-center gap-3">
            <span
              className={`font-display text-5xl tracking-wide ${LEVEL_STYLES[riskFactor.level].score}`}
            >
              {riskFactor.score}
            </span>
            <span
              className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold tracking-wider ${LEVEL_STYLES[riskFactor.level].chip}`}
            >
              {riskFactor.level}
            </span>
          </div>

          <div
            role="progressbar"
            aria-label={`Risk Factor ${riskFactor.score} out of 100`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={riskFactor.score}
            className="mt-3 h-5 overflow-hidden rounded-md border border-stadium-border bg-stadium-bg"
          >
            <div
              className={`h-full rounded-md ${LEVEL_STYLES[riskFactor.level].fill}`}
              style={{ width: `${riskFactor.score}%` }}
            ></div>
          </div>

          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {STRATA_ORDER.map((stratum) => {
              const entry = riskFactor.breakdown[stratum];
              if (!entry) return null;
              return (
                <div
                  key={stratum}
                  className="rounded-lg border border-stadium-border bg-stadium-bg/50 p-3"
                >
                  <div className="text-[9px] uppercase tracking-widest text-stadium-muted">
                    Stratum
                  </div>
                  <div className="mt-0.5 text-xs text-stadium-text/90">
                    <span className="font-semibold text-white">
                      {entry.count} {stratum.toUpperCase()}
                    </span>{" "}
                    <span className="text-stadium-muted">
                      · {formatMetric(entry.weight_sum)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-4 text-[10px] tracking-wider text-stadium-muted">
            Field of {watchlistCount} tracked competitors · raw {formatMetric(riskFactor.raw)} against a calibration ceiling of {formatMetric(riskFactor.ceiling)}.
          </p>
        </>
      )}
    </section>
  );
}
