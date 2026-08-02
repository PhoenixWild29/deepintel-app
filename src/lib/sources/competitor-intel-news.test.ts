import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchGoogleNewsQueriesMock = vi.hoisted(() => vi.fn());

vi.mock("./google-news", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./google-news")>();
  return { ...actual, fetchGoogleNewsQueries: fetchGoogleNewsQueriesMock };
});

import { COMPETITOR_QUERIES } from "./google-news";
import {
  competitorIntelNewsTestHooks,
  fetchCompetitorIntelNews,
} from "./competitor-intel-news";

describe("dedicated competitor-intelligence Google News lane", () => {
  beforeEach(() => fetchGoogleNewsQueriesMock.mockResolvedValue([]));

  it("contains exactly the eleven approved queries", () => {
    expect(competitorIntelNewsTestHooks.queries).toHaveLength(11);
    expect(competitorIntelNewsTestHooks.queries).toEqual([
      { q: '"Genius Sports"', category: "competitor", tags: ["genius-sports"] },
      { q: '"Relo Metrics"', category: "competitor", tags: ["relo-metrics"] },
      { q: '"SponsorCX"', category: "competitor", tags: ["sponsorcx"] },
      { q: '"Trajektory"', category: "competitor", tags: ["trajektory"] },
      { q: '"KORE Software" OR "KORE Planning"', category: "competitor", tags: ["kore-software"] },
      { q: '"Blinkfire Analytics"', category: "competitor", tags: ["blinkfire"] },
      { q: '"TwelveLabs"', category: "competitor", tags: ["twelvelabs"] },
      { q: '"Kantar Sport" OR "Hookit"', category: "competitor", tags: ["kantar"] },
      { q: '"GumGum"', category: "competitor", tags: ["gumgum"] },
      { q: '"sports tech" funding OR "Series A" OR "Series B" OR "Series C" OR "Series D"', category: "capital", tags: ["funding"] },
      { q: '"sports technology" acquisition', category: "capital", tags: ["m&a"] },
    ]);
    expect(competitorIntelNewsTestHooks.perQueryLimit).toBe(1);
    expect(competitorIntelNewsTestHooks.fetchResultCap).toBe(11);
  });

  it("runs every watchlist query on every refresh", async () => {
    await fetchCompetitorIntelNews();

    expect(fetchGoogleNewsQueriesMock).toHaveBeenCalledOnce();
    expect(fetchGoogleNewsQueriesMock).toHaveBeenCalledWith(COMPETITOR_QUERIES, {
      perQueryLimit: 1,
      source: "competitor_intel_news",
      logPrefix: "competitor-intel-news",
    });
  });
});
