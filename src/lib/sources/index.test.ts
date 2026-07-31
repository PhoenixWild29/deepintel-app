import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";
import { runSourceAgents, type SourceAgent } from "./source-orchestration";

function raw(source: string, index: number): RawItem {
  return {
    external_id: `${source}:${index}`,
    source,
    source_category: "news",
    source_name: source,
    url: `https://example.com/${source}/${index}`,
    headline: `${source} ${index}`,
    raw_summary: "summary",
    published_at: "2026-07-10T12:00:00.000Z",
  };
}

afterEach(() => vi.restoreAllMocks());

describe("source admission controls", () => {
  it("admits focus-area items in tier 1 ahead of lower-tier sources", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const result = await runSourceAgents([
      { name: "ambient", cap: 3, priority: 3, fetch: async () => [raw("ambient", 0)] },
      {
        name: "focus_area_news",
        cap: 9,
        priority: 1,
        fetch: async () => Array.from({ length: 10 }, (_, index) => raw("focus_area_news", index)),
      },
    ]);

    expect(result.items.slice(0, 9).every((item) => item.source === "focus_area_news")).toBe(true);
    expect(result.source_counts.focus_area_news).toMatchObject({ admitted: 9, cap: 9, priority_tier: 1 });
  });

  it("caps each source and round-robins higher tiers before lower tiers", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const agents: SourceAgent[] = [
      { name: "high_a", cap: 2, priority: 1, fetch: async () => [raw("high_a", 0), raw("high_a", 1), raw("high_a", 2)] },
      { name: "low", cap: 2, priority: 3, fetch: async () => [raw("low", 0), raw("low", 1)] },
      { name: "high_b", cap: 2, priority: 1, fetch: async () => [raw("high_b", 0), raw("high_b", 1)] },
    ];

    const result = await runSourceAgents(agents);

    expect(result.items.map((entry) => entry.external_id)).toEqual([
      "high_a:0",
      "high_b:0",
      "high_a:1",
      "high_b:1",
      "low:0",
      "low:1",
    ]);
    expect(result.source_counts.high_a).toMatchObject({ fetched: 3, admitted: 2, dropped_by_cap: 1 });
    expect(result.items.every((item) => item.priority_tier !== undefined)).toBe(true);
  });

  it("records a failed source without blocking successful sources", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const agents: SourceAgent[] = [
      { name: "failed", cap: 2, priority: 1, fetch: async () => Promise.reject(new Error("offline")) },
      { name: "ok", cap: 2, priority: 2, fetch: async () => [raw("ok", 0)] },
    ];

    const result = await runSourceAgents(agents);

    expect(result.items).toHaveLength(1);
    expect(result.source_counts.failed).toMatchObject({ status: "failed", error: "offline" });
  });

  it("does not call disabled sources and reports them explicitly", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const fetch = vi.fn(async () => [raw("disabled", 0)]);
    const result = await runSourceAgents([{
      name: "disabled",
      cap: 2,
      priority: 1,
      fetch,
      enabled: () => false,
      disabledReason: "blocked upstream",
    }]);

    expect(fetch).not.toHaveBeenCalled();
    expect(result.items).toEqual([]);
    expect(result.source_counts.disabled).toMatchObject({
      status: "disabled",
      disabled_reason: "blocked upstream",
    });
  });
});
