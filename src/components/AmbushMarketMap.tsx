"use client";
import { useState } from "react";
export interface AmbushMarketMapData {
  order: string[];
  byMarket: Record<string, {
    label: string; score: number;
    brands: Array<{ brand: string; intensity: number; note: string }>;
  }>;
}
function Heading() {
  return <div>
    <h2 className="font-display text-xl tracking-widest text-white">MARKET BY MARKET</h2>
    <p className="mt-1 text-xs text-stadium-text/60">
      Company by company, primary market by primary market, across the 11 US host cities.
    </p>
  </div>;
}
function IntensityPips({ value }: { value: number }) {
  return <span className="inline-flex gap-0.5" role="img" aria-label={`${value} of 5 intensity`}>
    {Array.from({ length: 5 }, (_, index) => <span key={index} aria-hidden="true"
      className={`h-1.5 w-1.5 rounded-full ${index < value ? "bg-accent-gold" : "bg-stadium-border"}`} />)}
  </span>;
}
export function AmbushMarketMap({ markets }: { markets?: AmbushMarketMapData }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const data = markets ?? { order: [], byMarket: {} };
  const populated = data.order.filter((id) => data.byMarket[id]);
  if (populated.length === 0) return <section className="rounded-2xl border border-stadium-border bg-stadium-panel p-5">
    <Heading />
    <p className="mt-4 text-sm text-stadium-muted">Market presence not yet mapped for this category.</p>
  </section>;

  const ranked = populated.sort((a, b) => data.byMarket[b].score - data.byMarket[a].score
    || data.order.indexOf(a) - data.order.indexOf(b));
  const maxScore = Math.max(1, ...ranked.map((id) => data.byMarket[id].score));
  return <section className="rounded-2xl border border-stadium-border bg-stadium-panel p-5">
    <div className="mb-4 flex items-start justify-between gap-4">
      <Heading />
      <span className="font-mono text-[10px] uppercase tracking-wider text-stadium-muted">11 host markets</span>
    </div>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {ranked.map((id, index) => {
        const market = data.byMarket[id];
        const open = expanded === id;
        return <div key={id} className="rounded-xl border border-stadium-border bg-stadium-bg/60">
          <button type="button" aria-expanded={open} aria-controls={`ambush-market-${id}`}
            onClick={() => setExpanded(open ? null : id)}
            className="w-full p-4 text-left hover:bg-stadium-panelHover">
            <div className="flex items-center justify-between gap-3">
              <div><span className="font-mono text-[9px] text-accent-blue">#{index + 1}</span>
                <h3 className="font-display text-lg tracking-wide text-white">{market.label}</h3></div>
              <span className="font-mono text-xs text-accent-gold">HEAT {market.score}</span>
            </div>
            <div className="my-3 h-1.5 overflow-hidden rounded-full bg-stadium-panel">
              <div className="h-full rounded-full bg-accent-blue" style={{ width: `${100 * market.score / maxScore}%` }} />
            </div>
            <div className="space-y-1.5">
              {market.brands.slice(0, 4).map((brand) => <div key={brand.brand}
                className="flex items-center justify-between gap-2 text-xs text-stadium-text/85">
                <span>{brand.brand}</span><IntensityPips value={brand.intensity} />
              </div>)}
              {market.brands.length === 0 && <span className="text-xs text-stadium-muted">No mapped brands</span>}
            </div>
            <span className="mt-3 block text-[9px] uppercase tracking-wider text-accent-blue">
              {open ? "Collapse market" : "Expand market"}
            </span>
          </button>
          {open && <div id={`ambush-market-${id}`} className="border-t border-stadium-border px-4 py-3">
            {market.brands.map((brand) => <div key={brand.brand} className="mb-2 last:mb-0">
              <div className="flex items-center justify-between gap-2 text-xs text-white">
                <span>{brand.brand}</span><IntensityPips value={brand.intensity} />
              </div>
              {brand.note && <p className="mt-0.5 text-[10px] text-stadium-muted">{brand.note}</p>}
            </div>)}
          </div>}
        </div>;
      })}
    </div>
    <p className="mt-4 text-[10px] text-stadium-muted">
      A geographic visualization is a future enhancement; v1 ranks the table-driven market field.
    </p>
  </section>;
}
