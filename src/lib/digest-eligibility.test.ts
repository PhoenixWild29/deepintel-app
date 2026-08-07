import { describe, expect, it } from "vitest";
import {
  DIGEST_RECOVERY_WINDOW_HOURS,
  SALES_PERSONAS,
  appendRecoveredItems,
  digestStoryKey,
  selectDigestRecoveryItems,
  uniqueDigestItemIds,
} from "@/lib/digest-eligibility";

const windowStart = "2026-08-02T00:02:51.081Z";
const windowEnd = "2026-08-03T00:02:51.081Z";

function candidate(overrides: Record<string, unknown> = {}) {
  return {
    id: "late-item",
    headline: "Late sponsorship signal - Publisher",
    source_name: "Publisher",
    published_at: "2026-07-31T19:03:42Z",
    reasoned_at: "2026-08-02T16:01:39.123Z",
    persona_relevance: ["dave"],
    ...overrides,
  };
}

function select(overrides: Partial<Parameters<typeof selectDigestRecoveryItems>[0]> = {}) {
  return selectDigestRecoveryItems({
    candidates: [candidate()],
    windowStart,
    windowEnd,
    appearedItemIds: new Set(),
    appearedStoryKeys: new Set(),
    specializedItemIds: new Set(),
    currentWindowItemIds: new Set(),
    ...overrides,
  });
}

describe("digest recovery eligibility", () => {
  it("keeps the approved five sales personas and excludes Jason", () => {
    expect(SALES_PERSONAS).toEqual(["steve", "dave", "sarah", "ryan", "michael"]);
    expect(SALES_PERSONAS).not.toContain("jason");
  });

  it("uses the approved 72-hour recovery bound", () => {
    expect(DIGEST_RECOVERY_WINDOW_HOURS).toBe(72);
  });

  it("admits a persona-qualified, previously unseen item published before the current window", () => {
    expect(select().map((item) => item.id)).toEqual(["late-item"]);
  });

  it("rejects an item published before the recency bound", () => {
    expect(select({
      candidates: [candidate({ published_at: "2026-07-30T00:02:50Z" })],
    })).toEqual([]);
  });

  it("rejects an item that already appeared in a digest", () => {
    expect(select({ appearedItemIds: new Set(["late-item"]) })).toEqual([]);
  });

  it("prevents the same item from appearing in consecutive digests", () => {
    const first = select();
    expect(first).toHaveLength(1);
    expect(select({ appearedItemIds: new Set(first.map((item) => item.id)) })).toEqual([]);
  });

  it("suppresses an exact syndicated-title duplicate already represented by another publisher", () => {
    const key = digestStoryKey(
      "Penn State Signs New Sponsorship Deal, Though Not For Jersey Patch - Sports Illustrated",
      "Sports Illustrated",
    );
    expect(select({
      candidates: [candidate({
        headline: "Penn State Signs New Sponsorship Deal, Though Not For Jersey Patch - Yahoo Sports",
        source_name: "Yahoo Sports",
      })],
      appearedStoryKeys: new Set([key]),
    })).toEqual([]);
  });

  it("gives the specialized sponsorship path precedence and records the item once", () => {
    const clemson = candidate({
      id: "8c77db66-205c-4128-a018-541bec6bdb67",
      headline: "See which 5 Clemson football players Nike signed to Blue Ribbon Elite NIL roster - Greenville Online",
      source_name: "Greenville Online",
      published_at: "2026-07-31T15:18:00Z",
      reasoned_at: "2026-08-02T04:00:49.349Z",
    });
    const specialized = new Set([clemson.id]);

    expect(select({
      candidates: [clemson],
      specializedItemIds: specialized,
    })).toEqual([]);
    expect(uniqueDigestItemIds([...specialized], [...specialized])).toEqual([clemson.id]);
  });

  it("preserves every existing publication-window item and appends recovery items", () => {
    const current = [{ id: "current-a" }, { id: "current-b" }];
    expect(appendRecoveredItems(current, [{ id: "late-item" }])).toEqual([
      { id: "current-a" },
      { id: "current-b" },
      { id: "late-item" },
    ]);
  });

  it("does not duplicate an item present in both current and recovered sets", () => {
    expect(appendRecoveredItems([{ id: "same" }], [{ id: "same" }])).toEqual([{ id: "same" }]);
  });

  it("handles a missing appearance record in both directions", () => {
    expect(select({ appearedItemIds: new Set() })).toHaveLength(1);
    expect(select({ appearedStoryKeys: new Set([digestStoryKey("Late sponsorship signal", null)]) }))
      .toEqual([]);
  });
});
