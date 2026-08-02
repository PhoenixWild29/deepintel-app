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
  selectCompetitorItems,
} from "./competitor-intel-news";
import type { RawItem } from "@/types";

function raw(queryIndex: number, itemIndex: number): RawItem {
  const query = COMPETITOR_QUERIES[queryIndex];
  return {
    external_id: `competitor:${queryIndex}:${itemIndex}`,
    source: "competitor_intel_news",
    source_category: query.category,
    source_name: "Fixture",
    url: `https://example.test/${queryIndex}/${itemIndex}`,
    headline: `Competitor ${queryIndex} item ${itemIndex}`,
    raw_summary: "Fixture summary",
    published_at: "2026-08-02T12:00:00.000Z",
    tags: query.tags,
  };
}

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
      { q: '"Kantar Sport" OR ("Hookit" sponsorship measurement)', category: "competitor", tags: ["kantar"] },
      { q: '"GumGum"', category: "competitor", tags: ["gumgum"] },
      { q: '"sports tech" funding OR "Series A" OR "Series B" OR "Series C" OR "Series D"', category: "capital", tags: ["funding"] },
      { q: '"sports technology" acquisition', category: "capital", tags: ["m&a"] },
    ]);
    expect(competitorIntelNewsTestHooks.perQueryLimit).toBe(3);
    expect(competitorIntelNewsTestHooks.fetchResultCap).toBe(33);
  });

  it("runs every watchlist query on every refresh", async () => {
    await fetchCompetitorIntelNews();

    expect(fetchGoogleNewsQueriesMock).toHaveBeenCalledOnce();
    expect(fetchGoogleNewsQueriesMock).toHaveBeenCalledWith(COMPETITOR_QUERIES, {
      perQueryLimit: 3,
      source: "competitor_intel_news",
      logPrefix: "competitor-intel-news",
    });
  });

  it("keeps more than one item from a query when more than one exists", () => {
    const items = [raw(0, 0), raw(0, 1), ...COMPETITOR_QUERIES.slice(1).map((_query, index) => raw(index + 1, 0))];

    const selected = selectCompetitorItems(items);

    expect(selected.filter((item) => item.tags?.includes("genius-sports"))).toHaveLength(2);
  });

  it("preserves one item from every productive query under lane contention", () => {
    const onePerQuery = COMPETITOR_QUERIES.map((_query, index) => raw(index, 0));
    const noisyVendor = Array.from({ length: 10 }, (_value, index) => raw(0, index + 1));

    const selected = selectCompetitorItems([...noisyVendor, ...onePerQuery], 11);

    expect(selected).toHaveLength(11);
    for (const query of COMPETITOR_QUERIES) {
      expect(selected.some((item) => query.tags.every((tag) => item.tags?.includes(tag)))).toBe(true);
    }
  });

  it("preserves every productive competitor query while preferring fresher candidates", () => {
    const items = COMPETITOR_QUERIES.flatMap((_query, queryIndex) =>
      Array.from({ length: 3 }, (_value, itemIndex) => ({
        ...raw(queryIndex, itemIndex),
        published_at: new Date(Date.UTC(2026, 7, itemIndex + 1)).toISOString(),
      }))
    );

    const selected = competitorIntelNewsTestHooks.selectCompetitorItemsForAdmission(items, 22);

    expect(selected).toHaveLength(22);
    for (const query of COMPETITOR_QUERIES) {
      expect(selected.some((item) => query.tags.every((tag) => item.tags?.includes(tag)))).toBe(true);
    }
  });
});
