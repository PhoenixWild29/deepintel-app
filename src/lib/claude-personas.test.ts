import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";

const createMock = vi.hoisted(() => vi.fn());

vi.mock("@anthropic-ai/sdk", () => ({
  default: class AnthropicMock {
    messages = { create: createMock };
  },
}));

import { scoreItem, SYSTEM_PROMPT } from "@/lib/claude";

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
  });

  it("retains Ryan and Michael actions and rejects unknown personas", async () => {
    const scored = await scoreItem(item);

    expect(scored.persona_relevance).toEqual(["ryan", "michael"]);
    expect(scored.ai_actions).toEqual({
      ryan: "Qualify the Charlotte account.",
      michael: "Review the golf hospitality inventory.",
    });
  });
});
