// @vitest-environment jsdom

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RiskFactor } from "@/lib/ambush-risk";
import { RiskFactorPanel } from "./RiskFactorPanel";

(globalThis as typeof globalThis & { React: typeof React }).React = React;

afterEach(cleanup);

const BEER_RISK_FACTOR: RiskFactor = {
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
};

describe("RiskFactorPanel", () => {
  it("renders the beer score, level, ordered strata, and calibration footer", () => {
    render(
      React.createElement(RiskFactorPanel, {
        riskFactor: BEER_RISK_FACTOR,
        watchlistCount: 34,
      })
    );

    expect(screen.getByText("88")).toBeTruthy();
    expect(screen.getByText("HIGH")).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Risk Factor 88 out of 100" })
    ).toBeTruthy();
    expect(screen.getByText("5 SUPER")).toBeTruthy();
    expect(screen.getByText("10 STRONG")).toBeTruthy();
    expect(screen.getByText("9 MID")).toBeTruthy();
    expect(screen.getByText("10 SMALL")).toBeTruthy();
    expect(
      screen.getByText(
        "Field of 34 tracked competitors · raw 118 against a calibration ceiling of 134."
      )
    ).toBeTruthy();
  });

  it("renders the honest not-yet-mapped state without a score", () => {
    render(React.createElement(RiskFactorPanel, { watchlistCount: 0 }));

    expect(
      screen.getByText(
        "Competitor field not yet mapped for this category. Risk Factor activates when the watchlist is seeded."
      )
    ).toBeTruthy();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("uses the established amber chip for a moderate score", () => {
    render(
      React.createElement(RiskFactorPanel, {
        riskFactor: { ...BEER_RISK_FACTOR, score: 52, level: "MODERATE" },
        watchlistCount: 34,
      })
    );

    const chip = screen.getByText("MODERATE");
    expect(chip.className).toContain("bg-amber-500/10");
    expect(chip.className).toContain("text-accent-gold");
  });
});
