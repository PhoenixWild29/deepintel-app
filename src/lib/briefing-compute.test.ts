import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Item, Severity, SourceCategory } from "@/types";

const { getServiceClientMock, state } = vi.hoisted(() => ({
  getServiceClientMock: vi.fn(),
  state: { main: [] as Item[], fallback: [] as Item[], itemQueries: 0 },
}));
const claudeCreateMock = vi.hoisted(() => vi.fn());
vi.mock("./supabase", () => ({ getServiceClient: getServiceClientMock }));
vi.mock("./claude", () => ({
  claude: { messages: { create: claudeCreateMock } }, MODEL: "test", SYSTEM_PROMPT: "test",
}));
const { computeBriefingForPersona } = await import("./briefing-compute");
const { EMPTY_BRIEF_FALLBACK, generateMorningBrief } = await import("./morning-brief");

function item(id: string, severity: Severity, source_category: SourceCategory): Item {
  return { id, external_id: id, source: "test", source_category, source_name: "Test",
    url: `https://example.test/${id}`, headline: id, raw_summary: id, ai_summary: id,
    ai_actions: {}, severity, persona_relevance: [], tags: [],
    published_at: "2026-07-20T12:00:00Z", fetched_at: "2026-07-20T12:00:00Z",
    reasoned_at: "2026-07-20T12:00:00Z" };
}

describe("computeBriefingForPersona worth_a_scan", () => {
  beforeEach(() => {
    state.main = []; state.fallback = []; state.itemQueries = 0;
    getServiceClientMock.mockReturnValue({
      from: (table: string) => {
        if (table === "profiles") return { select: () => ({ eq: () => ({ single: async () => ({
          data: { user_id: "steve", name: "Steve", role: "CEO",
            source_weights: { competitor: 1, news: 0.5 } },
        }) }) }) };
        if (table !== "items") throw new Error(`Unexpected table ${table}`);
        state.itemQueries += 1;
        let relevantOnly = false;
        const query = {
          gte: () => query,
          contains: () => { relevantOnly = true; return query; },
          order: () => query,
          limit: async () => ({ data: relevantOnly ? state.main : state.fallback, error: null }),
        };
        return { select: () => query };
      },
    });
  });

  it("leaves worth_a_scan empty when the main selection has items", async () => {
    state.main = [item("recent-low", "low", "competitor"), item("older-high", "high", "news")];
    state.fallback = [item("unused", "critical", "competitor")];
    const result = await computeBriefingForPersona("steve");
    expect(result?.computed.top_three.map((entry) => entry.id)).toEqual(["older-high", "recent-low"]);
    expect(result?.computed.worth_a_scan).toEqual([]);
    expect(state.itemQueries).toBe(1);
  });

  it("ranks an empty selection fallback with the same score and caps it at five", async () => {
    state.fallback = [
      item("critical-news", "critical", "news"), item("high-competitor", "high", "competitor"),
      item("medium-competitor", "medium", "competitor"), item("high-news", "high", "news"),
      item("low-competitor", "low", "competitor"), item("low-news", "low", "news"),
    ];
    const result = await computeBriefingForPersona("steve");
    expect(result?.computed.ordered_items).toEqual([]);
    expect(result?.computed.worth_a_scan.map((entry) => entry.id)).toEqual([
      "high-competitor", "critical-news", "medium-competitor", "high-news", "low-competitor",
    ]);
    const selected = new Set(result?.computed.top_three.map((entry) => entry.id));
    expect(result?.computed.worth_a_scan.every((entry) => !selected.has(entry.id))).toBe(true);
    expect(state.itemQueries).toBe(2);
  });
});

describe("empty morning brief copy", () => {
  it("acknowledges the quiet window without calling the LLM", async () => {
    const result = await generateMorningBrief("steve", "Steve", "CEO", []);
    expect(result.text).toBe(
      "A quiet news window. Nothing cleared your threshold; a few items worth a scan are below."
    );
    expect(result.fallback).toBe("empty");
    expect(result.text).toBe(EMPTY_BRIEF_FALLBACK);
    expect(claudeCreateMock).not.toHaveBeenCalled();
  });
});
