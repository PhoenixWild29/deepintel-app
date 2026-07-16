export const RISK_FACTOR_CEILING = 134;

export interface RiskFactor {
  score: number;
  level: "LOW" | "MODERATE" | "HIGH";
  raw: number;
  ceiling: number;
  breakdown: Record<string, { count: number; weight_sum: number }>;
}

interface RiskRow {
  stratum: string;
  weight: number;
  active: boolean;
}

export function computeRiskFactor(rows: RiskRow[]): RiskFactor {
  const breakdown: RiskFactor["breakdown"] = {};
  let raw = 0;
  for (const row of rows) {
    if (!row.active) continue;
    raw += row.weight;
    const entry = breakdown[row.stratum] ?? { count: 0, weight_sum: 0 };
    entry.count++;
    entry.weight_sum += row.weight;
    breakdown[row.stratum] = entry;
  }

  // 134 calibrates the published beer field (raw 118) to Risk Factor 88.
  const score = Math.min(100, Math.round((100 * raw) / RISK_FACTOR_CEILING));
  const level = score < 34 ? "LOW" : score < 67 ? "MODERATE" : "HIGH";
  return { score, level, raw, ceiling: RISK_FACTOR_CEILING, breakdown };
}
