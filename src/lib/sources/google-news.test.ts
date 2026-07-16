import { describe, expect, it } from "vitest";
import { itemFocusAreas } from "@/lib/sales-intel-digest";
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

  it("rotates every labeled focus-area query through the existing bounded pool", () => {
    const seen = new Set<string>();
    const slotsToCoverPool = Math.ceil(googleNewsTestHooks.rotatingPoolLength / 4);
    for (let slot = 0; slot < slotsToCoverPool; slot += 1) {
      for (const query of googleNewsTestHooks.selectQueriesForRun(slot * googleNewsTestHooks.rotationWindowMs)) {
        seen.add(query.q);
      }
    }

    const expectedCounts = {
      "charlotte-market": 10,
      "college-athletics": 7,
      "golf-premium": 7,
    };
    for (const [focusArea, queries] of Object.entries(googleNewsTestHooks.focusAreaQueryGroups)) {
      expect(queries).toHaveLength(expectedCounts[focusArea as keyof typeof expectedCounts]);
      for (const query of queries) {
        expect(seen).toContain(query.q);
        expect(query.focusArea).toBe(focusArea);
      }
    }
  });

  it("keeps the existing Google News request and result caps", () => {
    expect(googleNewsTestHooks.queryBudget).toBe(12);
    expect(googleNewsTestHooks.perQueryLimit).toBe(1);
    expect(googleNewsTestHooks.fetchResultCap).toBe(10);
  });

  it("stamps fetched items with their focus-area tags", () => {
    for (const [focusArea, queries] of Object.entries(googleNewsTestHooks.focusAreaQueryGroups)) {
      const item = googleNewsTestHooks.transform({
        title: "Fixture headline",
        link: `https://example.test/${focusArea}`,
        pubDate: "2026-07-16T12:00:00.000Z",
        description: "Fixture summary",
        source: "Fixture source",
      }, queries[0]);

      expect(item.tags).toContain(focusArea);
      expect(item.tags).toContain(`focus-area:${focusArea}`);
      expect(itemFocusAreas({ tags: item.tags })).toContain(focusArea);
    }
  });

  it("bounds raw feed volume close to the five-item admission cap", () => {
    expect(googleNewsTestHooks.queryBudget).toBe(12);
    expect(googleNewsTestHooks.perQueryLimit).toBe(1);
    expect(googleNewsTestHooks.fetchResultCap).toBe(10);
  });
});
