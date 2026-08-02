import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";

const createMock = vi.hoisted(() => vi.fn());

vi.mock("@anthropic-ai/sdk", () => ({
  default: class AnthropicMock {
    messages = { create: createMock };
  },
}));

import {
  applyCompetitorWatchlistSeverity,
  scoreItem,
  SYSTEM_PROMPT,
  type ScoredItem,
} from "@/lib/claude";

const item: RawItem = {
  external_id: "fixture",
  source: "google_news",
  source_category: "deals",
  source_name: "Fixture News",
  url: "https://example.test/fixture",
  headline: "Charlotte golf hospitality sponsorship fixture",
  raw_summary: "Fixture summary",
  published_at: "2026-07-16T12:00:00.000Z",
};

describe("Reasoner persona routing", () => {
  beforeEach(() => {
    createMock.mockResolvedValue({
      content: [{
        type: "text",
        text: JSON.stringify({
          ai_summary: "Sales signal.",
          ai_actions: {
            ryan: "Qualify the Charlotte account.",
            michael: "Review the golf hospitality inventory.",
            unknown: "Must be removed.",
          },
          severity: "high",
          source_category: "deals",
          persona_relevance: ["ryan", "michael", "unknown"],
          tags: ["charlotte-market", "golf-premium"],
        }),
      }],
      usage: {
        input_tokens: 10,
        output_tokens: 10,
        cache_read_input_tokens: 0,
        cache_creation_input_tokens: 0,
      },
    });
  });

  it("describes both sales personas and their focus areas in the cached prompt", () => {
    expect(SYSTEM_PROMPT).toContain("ryan - Ryan Kooser, Sales Lead");
    expect(SYSTEM_PROMPT).toContain("Charlotte-market commercial signals should tag ryan");
    expect(SYSTEM_PROMPT).toContain("michael - Michael Robichaud, Sales, Golf and Premium Events");
    expect(SYSTEM_PROMPT).toContain("Golf sponsorship, hospitality, and premium-event signals should tag michael");
    expect(SYSTEM_PROMPT).toContain("Route college-athletics commercial signals to dave");
    expect(SYSTEM_PROMPT).toContain("A clear commercial sports signal must not be stored with an empty persona_relevance array");
    expect(SYSTEM_PROMPT).toContain("material new or renewed naming-rights, jersey, title-sponsorship, or multimedia-rights deal");
  });

  it("retains Ryan and Michael actions and rejects unknown personas", async () => {
    const scored = await scoreItem(item);

    expect(scored.persona_relevance).toEqual(["ryan", "michael"]);
    expect(scored.ai_actions).toEqual({
      ryan: "Qualify the Charlotte account.",
      michael: "Review the golf hospitality inventory.",
    });
  });

  it.each([
    ["focus-area:charlotte-market", "ryan"],
    ["focus-area:college-athletics", "dave"],
    ["focus-area:golf-premium", "michael"],
  ] as const)("maps %s to %s even when the model omits relevance", async (tag, persona) => {
    createMock.mockResolvedValueOnce({
      content: [{
        type: "text",
        text: JSON.stringify({
          ai_summary: "Commercial focus signal.",
          ai_actions: {},
          severity: "medium",
          source_category: "deals",
          persona_relevance: [],
          tags: ["sponsorship"],
        }),
      }],
      usage: { input_tokens: 10, output_tokens: 10 },
    });

    const scored = await scoreItem({ ...item, tags: [tag] });

    expect(scored.persona_relevance[0]).toBe(persona);
    expect(scored.ai_actions[persona]).toBeTruthy();
    expect(scored.tags).not.toContain("no-sportsbiz-hook");
  });

  it("preserves honest empty relevance for an item with no sales hook", async () => {
    createMock.mockResolvedValueOnce({
      content: [{
        type: "text",
        text: JSON.stringify({
          ai_summary: "Routine result.",
          ai_actions: {},
          severity: "low",
          source_category: "property",
          persona_relevance: [],
          tags: ["scores"],
        }),
      }],
      usage: { input_tokens: 10, output_tokens: 10 },
    });

    const scored = await scoreItem({
      ...item,
      headline: "Team posts routine final score",
      raw_summary: "Game result and standings update.",
      tags: [],
    });

    expect(scored.persona_relevance).toEqual([]);
    expect(scored.ai_actions).toEqual({});
    expect(scored.tags).toContain("no-sportsbiz-hook");
  });

  it("routes an explicit naming-rights sales hook to Dave when no focus tag applies", async () => {
    createMock.mockResolvedValueOnce({
      content: [{
        type: "text",
        text: JSON.stringify({
          ai_summary: "Venue naming-rights opportunity.",
          ai_actions: {},
          severity: "medium",
          source_category: "deals",
          persona_relevance: [],
          tags: ["naming-rights"],
        }),
      }],
      usage: { input_tokens: 10, output_tokens: 10 },
    });

    const scored = await scoreItem({
      ...item,
      headline: "Regional venue opens naming rights process",
      raw_summary: "The property is seeking a new commercial partner.",
      tags: ["naming-rights"],
    });

    expect(scored.persona_relevance).toEqual(["dave"]);
    expect(scored.ai_actions.dave).toBeTruthy();
  });
});

describe("competitor watchlist severity", () => {
  const lowScore: ScoredItem = {
    ai_summary: "Fixture.",
    ai_actions: { steve: "Review the competitive implication.", jason: "Compare the capability impact." },
    severity: "low",
    source_category: "competitor",
    persona_relevance: ["steve", "jason"],
    tags: ["sponsorcx", "competitor"],
  };

  it.each([
    ["new customer", "SponsorCX announces an NFL team as a new customer"],
    ["product launch", "SponsorCX launches a new sponsorship valuation product"],
    ["funding announcement", "SponsorCX announces a Series A funding round"],
    ["partnership", "SponsorCX partners with a major sports property"],
    ["executive hire", "SponsorCX appoints Jane Doe as Chief Revenue Officer"],
  ])("elevates a non-Relo competitor %s", (_category, headline) => {
    const scored = applyCompetitorWatchlistSeverity({
      ...item,
      source: "competitor_intel_news",
      source_category: "competitor",
      headline,
      tags: ["sponsorcx"],
    }, lowScore);

    expect(scored.severity).toBe("high");
    expect(scored.persona_relevance).toEqual(["steve", "jason"]);
  });

  it("does not elevate a routine competitor mention", () => {
    const scored = applyCompetitorWatchlistSeverity({
      ...item,
      source: "competitor_intel_news",
      source_category: "competitor",
      headline: "Sports sponsorship software roundup names SponsorCX among ten vendors",
      raw_summary: "Commentary compares platform names without reporting a company action.",
      tags: ["sponsorcx"],
    }, lowScore);

    expect(scored.severity).toBe("low");
  });

  it("does not elevate an unrelated product that uses the Hookit name", () => {
    const scored = applyCompetitorWatchlistSeverity({
      ...item,
      source: "competitor_intel_news",
      source_category: "competitor",
      headline: "3M unveils new Hookit Blue Net Abrasives for cleaner sanding",
      raw_summary: "3M unveiled a hook-and-loop abrasive product for body shops.",
      tags: ["kantar"],
    }, lowScore);

    expect(scored.severity).toBe("low");
  });

  it("documents all five action categories and the routine-mention guard", () => {
    expect(SYSTEM_PROMPT).toContain("new customer, product launch, funding announcement, partnership, or executive hire");
    expect(SYSTEM_PROMPT).toContain("Routine mentions, commentary, listicles, comparisons, and roundups");
  });
});
