import { describe, expect, it } from "vitest";
import { googleNewsTestHooks } from "./google-news";

describe("Google News query expansion", () => {
  it("keeps every four-hour run within the query budget", () => {
    for (let slot = 0; slot < 8; slot += 1) {
      const selected = googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs);
      expect(selected).toHaveLength(googleNewsTestHooks.queryBudget);
      expect(new Set(selected.map((query) => query.q)).size).toBe(selected.length);
    }
  });

  it("rotates every league and SBJ proxy query through bounded runs", () => {
    const seen = new Set<string>();
    for (let slot = 0; slot < 10; slot += 1) {
      for (const query of googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs)) {
        seen.add(query.q);
      }
    }

    for (const query of googleNewsTestHooks.expansionQueries) expect(seen).toContain(query.q);
    expect(googleNewsTestHooks.expansionQueries).toHaveLength(26);
    expect(seen).toContain('(\"USOPC\" OR \"LA28\") \"official partner\"');
  });

  it("keeps focus-area queries out of the general rotation", () => {
    const slotsToCoverPool = Math.ceil(googleNewsTestHooks.rotatingPoolLength / 4);
    for (let slot = 0; slot < slotsToCoverPool; slot += 1) {
      const selected = googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs);
      expect(selected.every((query) => query.focusArea === undefined)).toBe(true);
    }
  });

  it("keeps the general Google News rotation bounded after core queries move out", () => {
    expect(googleNewsTestHooks.queryBudget).toBe(4);
    expect(googleNewsTestHooks.perQueryLimit).toBe(1);
    expect(googleNewsTestHooks.fetchResultCap).toBe(4);
  });

});
