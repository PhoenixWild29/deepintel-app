import { describe, expect, it } from "vitest";
import { FOCUS_AREA_KEYS, type FocusAreaKey } from "@/lib/focus-areas";
import { itemFocusAreas } from "@/lib/sales-intel-digest";
import type { RawItem } from "@/types";
import { googleNewsTestHooks } from "./google-news";
import { focusAreaNewsTestHooks } from "./focus-area-news";

function raw(focusArea: FocusAreaKey, index: number): RawItem {
  return {
    external_id: `${focusArea}:${index}`,
    source: "focus_area_news",
    source_category: "deals",
    source_name: "Fixture",
    url: `https://example.test/${focusArea}/${index}`,
    headline: `${focusArea} sponsorship ${index}`,
    raw_summary: "Commercial signal",
    published_at: "2026-07-31T12:00:00.000Z",
    tags: [focusArea, `focus-area:${focusArea}`],
  };
}

describe("dedicated focus-area Google News lane", () => {
  it("runs all 24 focus queries every run with three results allowed per query", () => {
    expect(focusAreaNewsTestHooks.queryCount).toBe(24);
    expect(focusAreaNewsTestHooks.perQueryLimit).toBe(3);
    expect(focusAreaNewsTestHooks.fetchResultCap).toBe(27);
    expect(focusAreaNewsTestHooks.queryGroups["charlotte-market"]).toHaveLength(10);
    expect(focusAreaNewsTestHooks.queryGroups["college-athletics"]).toHaveLength(7);
    expect(focusAreaNewsTestHooks.queryGroups["golf-premium"]).toHaveLength(7);
  });

  it("guarantees equal focus-area representation inside the candidate pool", () => {
    const grouped = Object.fromEntries(
      FOCUS_AREA_KEYS.map((focusArea) => [
        focusArea,
        Array.from({ length: 6 }, (_, index) => raw(focusArea, index)),
      ]),
    ) as Record<FocusAreaKey, RawItem[]>;

    const selected = focusAreaNewsTestHooks.selectFocusAreaItems(grouped);

    expect(selected).toHaveLength(18);
    for (const focusArea of FOCUS_AREA_KEYS) {
      expect(selected.filter((item) => item.tags?.includes(focusArea))).toHaveLength(6);
    }
  });

  it("preserves equal focus-area representation when the registry cap is applied", () => {
    const items = FOCUS_AREA_KEYS.flatMap((focusArea) =>
      Array.from({ length: 6 }, (_, index) => ({
        ...raw(focusArea, index),
        published_at: new Date(Date.UTC(2026, 7, 2, 12, index)).toISOString(),
      }))
    );

    const selected = focusAreaNewsTestHooks.selectFocusAreaItemsForAdmission(items, 9);

    expect(selected).toHaveLength(9);
    for (const focusArea of FOCUS_AREA_KEYS) {
      expect(selected.filter((item) => item.tags?.includes(focusArea))).toHaveLength(3);
    }
  });

  it("emits tags recognized by digest focus mapping", () => {
    for (const focusArea of FOCUS_AREA_KEYS) {
      const query = focusAreaNewsTestHooks.queryGroups[focusArea][0];
      const item = googleNewsTestHooks.transform({
        title: "Fixture headline",
        link: `https://example.test/${focusArea}`,
        pubDate: "2026-07-31T12:00:00.000Z",
        description: "Fixture summary",
        source: "Fixture source",
      }, query, "focus_area_news");

      expect(item.source).toBe("focus_area_news");
      expect(itemFocusAreas({ tags: item.tags })).toContain(focusArea);
    }
  });
});
