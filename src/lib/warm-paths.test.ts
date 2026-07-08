import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => {
    throw new Error("test does not read from Supabase");
  }),
}));

import { warmPathsTestHooks, type WarmPath } from "@/lib/warm-paths";

function path(id: string, strength: WarmPath["rank_strength"], accessed: string, confidence: number): WarmPath {
  return {
    id,
    status: "reviewed",
    elements: [],
    rank_strength: strength,
    rank_accessed_at: accessed,
    rank_confidence: confidence,
  };
}

describe("warm path ranking", () => {
  it("sorts by explicitness, then recency, then confidence", () => {
    const ranked = warmPathsTestHooks.sortPaths([
      path("weak-new", "weak_public", "2026-07-08T00:00:00Z", 0.99),
      path("explicit-old", "explicit", "2026-01-01T00:00:00Z", 0.7),
      path("explicit-new", "explicit", "2026-07-01T00:00:00Z", 0.6),
      path("explicit-newer-confidence", "explicit", "2026-07-01T00:00:00Z", 0.9),
    ]);

    expect(ranked.map((item) => item.id)).toEqual([
      "explicit-newer-confidence",
      "explicit-new",
      "explicit-old",
      "weak-new",
    ]);
  });
});
