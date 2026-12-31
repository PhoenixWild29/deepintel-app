import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";

const createMock = vi.hoisted(() => vi.fn());

vi.mock("@anthropic-ai/sdk", () => ({
  default: class AnthropicMock {
    messages = { create: createMock };
  },
}));

import { scoreItem, SOURCE_GROUNDING_RULE, SYSTEM_PROMPT } from "@/lib/claude";
import { generateMorningBrief } from "@/lib/morning-brief";

// Regression fixture: on 2026-12-29 a venue story was reported as a possible
// title-sponsor change, although the sponsor was signed through 2030.
const venueStory: RawItem = {
  external_id: "genesis-riviera",
  source: "front_office_sports",
  source_category: "news",
  source_name: "Front Office Sports",
  url: "https://example.test/genesis-riviera",
  headline: "Tiger's Tournament Is Key Puzzle Piece for 2028 PGA Tour Schedule",
  raw_summary: "It's expected that Riviera Country Club will no longer host the premier event.",
  published_at: "2026-12-28T12:00:00.000Z",
};

function sentUserPrompt(): string {
  return createMock.mock.calls[0][0].messages[0].content;
}

describe("source grounding rule", () => {
  beforeEach(() => {
    createMock.mockReset();
    createMock.mockResolvedValue({
      content: [{
        type: "text",
        text: JSON.stringify({
          ai_summary: "Riviera may stop hosting the event.",
          ai_actions: { michael: "Track the venue decision." },
          severity: "medium",
          source_category: "property",
          persona_relevance: ["michael"],
          tags: ["pga-tour"],
        }),
      }],
      usage: { input_tokens: 10, output_tokens: 10 },
    });
  });

  it("forbids unsupported sponsor, deal and sales claims", () => {
    expect(SOURCE_GROUNDING_RULE).toContain("sponsor may leave or change");
    expect(SOURCE_GROUNDING_RULE).toContain("a deal may end");
    expect(SOURCE_GROUNDING_RULE).toContain("a sales opening exists");
    expect(SOURCE_GROUNDING_RULE).toContain("change of venue");
  });

  it("is sent with every scored item, alongside the feed text", async () => {
    await scoreItem(venueStory);
    expect(sentUserPrompt()).toContain(venueStory.raw_summary);
    expect(sentUserPrompt()).toContain(SOURCE_GROUNDING_RULE);
  });

  it("is sent with the briefing narrative", async () => {
    await generateMorningBrief("dave", "Dave", "CMO", [{
      severity: "medium",
      source_category: "property",
      headline: venueStory.headline,
      ai_summary: "Riviera may stop hosting the event.",
      action_for_them: null,
    }]);
    expect(sentUserPrompt()).toContain(SOURCE_GROUNDING_RULE);
  });

  it("stays out of the prompt shared with other agents", () => {
    expect(SYSTEM_PROMPT).not.toContain(SOURCE_GROUNDING_RULE);
  });
});
