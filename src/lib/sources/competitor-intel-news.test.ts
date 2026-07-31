import { describe, expect, it } from "vitest";
import { competitorIntelNewsTestHooks } from "./competitor-intel-news";

describe("dedicated competitor-intelligence Google News lane", () => {
  it("runs all seven approved queries every run within a seven-item cap", () => {
    expect(competitorIntelNewsTestHooks.queries).toEqual([
      { q: '"Genius Sports"', category: "competitor", tags: ["genius-sports"] },
      { q: '"Relo Metrics"', category: "competitor", tags: ["relo-metrics"] },
      { q: '"TwelveLabs"', category: "competitor", tags: ["twelvelabs"] },
      { q: '"Kantar Sport" OR "Hookit"', category: "competitor", tags: ["kantar"] },
      { q: '"GumGum"', category: "competitor", tags: ["gumgum"] },
      { q: '"sports tech" funding OR "Series A" OR "Series B" OR "Series C" OR "Series D"', category: "capital", tags: ["funding"] },
      { q: '"sports technology" acquisition', category: "capital", tags: ["m&a"] },
    ]);
    expect(competitorIntelNewsTestHooks.perQueryLimit).toBe(1);
    expect(competitorIntelNewsTestHooks.fetchResultCap).toBe(7);
  });
});
