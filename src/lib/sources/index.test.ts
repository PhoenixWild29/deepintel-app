import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";
import { runSourceAgents, type SourceAgent } from "./source-orchestration";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test-anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-service-role-key";
});

import { SOURCE_AGENTS } from "./index";
import { isSportsBusinessRelevant } from "./relevance-filter";

const PRE_PR_SOURCE_CAPS: Record<string, number> = {
  focus_area_news: 9,
  anchor_sponsor_news: 8,
  competitor_intel_news: 22,
  sports_business_journal: 3,
  business_wire_sports: 5,
  sec_edgar: 5,
  pga_tour_news: 5,
  sportspro: 5,
  sports_travel: 5,
  front_office_sports: 5,
  sportico: 5,
  bloomberg_sports: 5,
  sportstechx: 5,
  sportcal: 3,
  usopc: 3,
  sports_tech_investments: 3,
  federal_register: 3,
  nfl_news: 3,
  mls_news: 4,
  nascar_news: 3,
  globe_newswire: 2,
  pr_newswire: 2,
  nba_pr: 2,
  google_news: 5,
  mlb_news: 1,
  formula_one: 1,
  reddit: 3,
  hackernews: 1,
  bleacher_report: 1,
  espn: 1,
  ncaa_news: 2,
};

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

const noStoredItems = async (externalIds: readonly string[]) => ({
  existingIds: new Set<string>(),
  errors: [],
  checked: externalIds.length,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("source admission controls", () => {
  it("never lowers a source cap below its value before this PR", () => {
    const currentCaps = new Map(SOURCE_AGENTS.map((agent) => [agent.name, agent.cap]));
    for (const [source, baselineCap] of Object.entries(PRE_PR_SOURCE_CAPS)) {
      expect(currentCaps.get(source), source).toBeGreaterThanOrEqual(baselineCap);
    }
  });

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
    ], noStoredItems);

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

    const result = await runSourceAgents(agents, noStoredItems);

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

  it("filters before applying the cap and reports the dropped count", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const result = await runSourceAgents([{
      name: "filtered",
      cap: 1,
      priority: 2,
      filter: (entry) => entry.headline.includes("sponsorship"),
      fetch: async () => [raw("noise", 0), { ...raw("signal", 1), headline: "Title sponsorship" }],
    }], noStoredItems);

    expect(result.items.map((entry) => entry.source)).toEqual(["signal"]);
    expect(result.source_counts.filtered).toMatchObject({
      fetched: 2,
      admitted: 1,
      dropped_by_filter: 1,
      dropped_by_cap: 0,
    });
  });

  it("records a failed source without blocking successful sources", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const agents: SourceAgent[] = [
      { name: "failed", cap: 2, priority: 1, fetch: async () => Promise.reject(new Error("offline")) },
      { name: "ok", cap: 2, priority: 2, fetch: async () => [raw("ok", 0)] },
    ];

    const result = await runSourceAgents(agents, noStoredItems);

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
    }], noStoredItems);

    expect(fetch).not.toHaveBeenCalled();
    expect(result.items).toEqual([]);
    expect(result.source_counts.disabled).toMatchObject({
      status: "disabled",
      disabled_reason: "blocked upstream",
    });
  });

  it("deduplicates the full fetched set before applying the source cap", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const lookup = vi.fn(async (externalIds: readonly string[]) => ({
      existingIds: new Set(["source:0", "source:1"]),
      errors: [],
      checked: externalIds.length,
    }));
    const result = await runSourceAgents([{
      name: "source",
      cap: 2,
      priority: 1,
      fetch: async () => Array.from({ length: 5 }, (_, index) => raw("source", index)),
    }], lookup);

    expect(lookup).toHaveBeenCalledWith([
      "source:0",
      "source:1",
      "source:2",
      "source:3",
      "source:4",
    ]);
    expect(result.items.map((item) => item.external_id)).toEqual(["source:2", "source:3"]);
    expect(result.source_counts.source).toMatchObject({
      fetched: 5,
      survived_dedup: 3,
      already_stored: 2,
      admitted: 2,
      dropped_by_cap: 1,
      cap: 2,
    });
  });

  it("never admits more than each source cap after stored items are removed", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const agents: SourceAgent[] = SOURCE_AGENTS.map((agent) => ({
      ...agent,
      enabled: () => true,
      filter: undefined,
      selectForAdmission: undefined,
      fetch: async () => Array.from(
        { length: agent.cap + 3 },
        (_, index) => raw(agent.name, index)
      ),
    }));

    const result = await runSourceAgents(agents, noStoredItems);

    for (const agent of agents) {
      expect(result.source_counts[agent.name].admitted, agent.name).toBe(agent.cap);
    }
  });

  it("uses freshness only for cap selection and preserves source order among selected items", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const oldest = { ...raw("source", 0), published_at: "2026-05-13T12:00:00.000Z" };
    const newest = { ...raw("source", 1), published_at: "2026-08-02T12:00:00.000Z" };
    const middle = { ...raw("source", 2), published_at: "2026-07-01T12:00:00.000Z" };

    const result = await runSourceAgents([{
      name: "source",
      cap: 2,
      priority: 1,
      fetch: async () => [oldest, newest, middle],
    }], noStoredItems);

    expect(result.items.map((item) => item.external_id)).toEqual(["source:1", "source:2"]);
  });

  it("keeps an older newly detected Allstate and ACC item when it fits the cap", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const allstateAcc = {
      ...raw("focus_area_news", 0),
      headline: "Allstate and ACC announce sponsorship",
      published_at: "2026-05-13T12:00:00.000Z",
    };

    const result = await runSourceAgents([{
      name: "focus_area_news",
      cap: 9,
      priority: 1,
      fetch: async () => [allstateAcc],
    }], noStoredItems);

    expect(result.items).toEqual([{ ...allstateAcc, priority_tier: 1 }]);
  });
});

describe("production source registry", () => {
  it("defaults pure Google lanes off while the direct focus-area lane remains enabled", () => {
    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "0");
    const byName = new Map(SOURCE_AGENTS.map((agent) => [agent.name, agent]));

    for (const name of [
      "google_news",
      "anchor_sponsor_news",
      "competitor_intel_news",
    ]) {
      expect(byName.get(name)?.enabled?.(), name).toBe(false);
      expect(byName.get(name)?.disabledReason, name).toContain("robots.txt");
    }

    for (const name of [
      "sec_edgar",
      "federal_register",
      "reddit",
      "pr_newswire",
      "hackernews",
      "sports_tech_investments",
      "focus_area_news",
    ]) {
      expect(byName.get(name)?.enabled?.() ?? true, name).toBe(true);
    }

    expect(byName.get("focus_area_news")).toMatchObject({ cap: 9, priority: 1 });
  });

  it("retains every registered source exactly once", () => {
    const names = SOURCE_AGENTS.map((agent) => agent.name);
    expect(new Set(names).size).toBe(names.length);
    expect([...names].sort()).toEqual([
      "anchor_sponsor_news",
      "bleacher_report",
      "bloomberg_sports",
      "business_wire_sports",
      "competitor_intel_news",
      "espn",
      "federal_register",
      "focus_area_news",
      "formula_one",
      "front_office_sports",
      "globe_newswire",
      "google_news",
      "hackernews",
      "mlb_news",
      "mls_news",
      "nascar_news",
      "nba_pr",
      "ncaa_news",
      "nfl_news",
      "pga_tour_news",
      "pr_newswire",
      "reddit",
      "sec_edgar",
      "sportcal",
      "sportico",
      "sports_business_journal",
      "sports_business_ventures",
      "sports_tech_investments",
      "sports_travel",
      "sportspro",
      "sportstechx",
      "usopc",
    ].sort());
  });

  it("filters the generic wires and fan-sports feeds", () => {
    const filtered = SOURCE_AGENTS.filter((agent) => agent.filter === isSportsBusinessRelevant)
      .map((agent) => agent.name);
    expect(filtered).toEqual(expect.arrayContaining([
      "pr_newswire",
      "globe_newswire",
      "business_wire_sports",
      "espn",
      "bleacher_report",
      "mlb_news",
      "nfl_news",
      "formula_one",
      "nascar_news",
      "ncaa_news",
      "pga_tour_news",
      "mls_news",
    ]));
  });
});
