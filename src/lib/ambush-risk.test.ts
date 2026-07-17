import { describe, expect, it } from "vitest";
import { computeRiskFactor } from "./ambush-risk";

const rows = (count: number, stratum: string, weight: number, active = true) =>
  Array.from({ length: count }, () => ({ stratum, weight, active }));

describe("computeRiskFactor", () => {
  it("calibrates the published beer field to 88 HIGH", () => {
    const result = computeRiskFactor([
      ...rows(5, "super", 8),
      ...rows(10, "strong", 5),
      ...rows(9, "mid", 2),
      ...rows(10, "small", 1),
    ]);

    expect(result).toEqual({
      score: 88,
      level: "HIGH",
      raw: 118,
      ceiling: 134,
      breakdown: {
        super: { count: 5, weight_sum: 40 },
        strong: { count: 10, weight_sum: 50 },
        mid: { count: 9, weight_sum: 18 },
        small: { count: 10, weight_sum: 10 },
      },
    });
  });

  it("pins the production payments field at 55 MODERATE", () => {
    const result = computeRiskFactor([
      ...rows(3, "super", 8),
      ...rows(7, "strong", 5),
      ...rows(5, "mid", 2),
      ...rows(5, "small", 1),
    ]);

    expect(result).toEqual({
      score: 55,
      level: "MODERATE",
      raw: 74,
      ceiling: 134,
      breakdown: {
        super: { count: 3, weight_sum: 24 },
        strong: { count: 7, weight_sum: 35 },
        mid: { count: 5, weight_sum: 10 },
        small: { count: 5, weight_sum: 5 },
      },
    });
  });

  it("pins the production apparel field at 43 MODERATE", () => {
    const result = computeRiskFactor([
      ...rows(2, "super", 8),
      ...rows(5, "strong", 5),
      ...rows(6, "mid", 2),
      ...rows(5, "small", 1),
    ]);

    expect(result).toEqual({
      score: 43,
      level: "MODERATE",
      raw: 58,
      ceiling: 134,
      breakdown: {
        super: { count: 2, weight_sum: 16 },
        strong: { count: 5, weight_sum: 25 },
        mid: { count: 6, weight_sum: 12 },
        small: { count: 5, weight_sum: 5 },
      },
    });
  });

  it("returns zero LOW for empty or inactive-only input", () => {
    const zero = { score: 0, level: "LOW", raw: 0, ceiling: 134, breakdown: {} };
    expect(computeRiskFactor([])).toEqual(zero);
    expect(computeRiskFactor(rows(3, "super", 8, false))).toEqual(zero);
  });

  it("excludes inactive rows", () => {
    expect(computeRiskFactor([...rows(1, "strong", 5), ...rows(2, "super", 8, false)]))
      .toMatchObject({ raw: 5, score: 4, level: "LOW" });
  });

  it("keeps a two-brand tech-like field LOW", () => {
    expect(computeRiskFactor(rows(2, "super", 8))).toMatchObject({
      raw: 16,
      score: 12,
      level: "LOW",
    });
  });
});
