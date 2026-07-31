import { describe, expect, it } from "vitest";
import { googleNewsTestHooks } from "./google-news";

describe("Google News query expansion", () => {
  it("keeps every four-hour run within the query budget", () => {
    for (let slot = 0; slot < 9; slot += 1) {
      const selected = googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs);
      expect(selected).toHaveLength(googleNewsTestHooks.queryBudget);
      expect(new Set(selected.map((query) => query.q)).size).toBe(selected.length);
    }
  });

  it("rotates every league and SBJ proxy query through bounded runs", () => {
    const seen = new Set<string>();
    for (let slot = 0; slot < 9; slot += 1) {
      for (const query of googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs)) {
        seen.add(query.q);
      }
    }

    for (const query of googleNewsTestHooks.expansionQueries) expect(seen).toContain(query.q);
    expect(googleNewsTestHooks.expansionQueries).toHaveLength(26);
    expect(seen).toContain('(\"USOPC\" OR \"LA28\") \"official partner\"');
  });

  it("covers the reduced 33-query pool within nine runs", () => {
    const seen = new Set<string>();
    for (let slot = 0; slot < 9; slot += 1) {
      for (const query of googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs)) {
        seen.add(query.q);
      }
    }

    expect(googleNewsTestHooks.rotatingPoolLength).toBe(33);
    expect(seen.size).toBe(33);
  });

  it("keeps focus-area queries out of the general rotation", () => {
    for (let slot = 0; slot < 9; slot += 1) {
      const selected = googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs);
      expect(selected.every((query) => query.focusArea === undefined)).toBe(true);
    }
  });

  it("keeps dedicated competitor queries out of the general rotation", () => {
    const competitorQueries = new Set(googleNewsTestHooks.competitorQueries.map((query) => query.q));
    for (let slot = 0; slot < 9; slot += 1) {
      const selected = googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs);
      expect(selected.every((query) => !competitorQueries.has(query.q))).toBe(true);
    }
  });

  it("keeps the general Google News rotation bounded", () => {
    expect(googleNewsTestHooks.queryBudget).toBe(4);
    expect(googleNewsTestHooks.perQueryLimit).toBe(1);
    expect(googleNewsTestHooks.fetchResultCap).toBe(4);
  });
});
