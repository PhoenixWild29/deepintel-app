import { beforeEach, describe, expect, it, vi } from "vitest";

const { claudeCreateMock } = vi.hoisted(() => ({
  claudeCreateMock: vi.fn(),
}));

vi.mock("@/lib/claude", () => ({
  claude: { messages: { create: claudeCreateMock } },
  MODEL: "test-model",
  SYSTEM_PROMPT: "cached-system-prompt",
}));

vi.mock("@/lib/supabase", () => ({
  supabase: {},
  getServiceClient: vi.fn(() => {
    throw new Error("implementation-generator tests do not read from Supabase");
  }),
}));

import {
  generateImplementation,
  IMPLEMENTATION_RELATIONSHIP_CONTEXT_RULE,
} from "@/lib/implementation-generator";
import type { RelationshipContext } from "@/lib/relationship-context";
import type { ProspectFullSignal } from "@/lib/revenue-engine";

interface ClaudeParams {
  system: Array<{ text: string }>;
  messages: Array<{ role: string; content: string }>;
}

const signal: ProspectFullSignal = {
  item: {
    id: "item-1",
    headline: "Acme Sports raises growth capital",
    ai_summary: "Acme Sports is investing in fan engagement.",
    raw_summary: "Acme Sports announced a growth round tied to stadium experience expansion.",
    severity: "high",
    source_category: "investment",
    source_name: "Example News",
    published_at: "2026-07-08T00:00:00Z",
    tags: ["sportsbiz"],
    persona_relevance: ["steve"],
  },
  accounts: [
    {
      account_id: "acct-1",
      canonical_name: "Acme Sports",
      industry: "Sports",
      region: "US",
      is_anchor: true,
      confidence: 0.98,
    },
  ],
};

const relationshipContext: RelationshipContext = {
  account_id: "acct-1",
  brand_ids: ["brand-1"],
  paths: [
    {
      path_id: "path-1",
      edge_ids: ["rel-1"],
      elements: [
        {
          relationship_id: "rel-1",
          person_name: "Jane Smith",
          person_title: "Chief Marketing Officer",
          relationship_kind: "decision_maker_for",
          target_label: "Acme Sports",
          relationship_strength: "explicit",
          source_label: "Leadership page",
          source_accessed_at: "2026-07-08T00:00:00Z",
        },
      ],
    },
  ],
};

function implementationMarkdown(): string {
  return `## Who they are
Acme Sports is a real prospect with a capital signal tied to fan engagement and venue growth. The available signal describes a business investing in stadium experience expansion and gives the team a concrete reason to review the account now.

## Why this signal matters now
The financing moment suggests budget, executive attention, and an active planning cycle. It is specific enough for SportsBiz to frame a timely business conversation around growth initiatives instead of a generic sponsorship pitch.

## Why SportsBiz might be a fit
SportsBiz can connect the two-sided engine, standalone-app rationale, compliance boundary, and privacy-aware operating model to the prospect's growth priorities. The fit should stay grounded in those named Strategy.md concepts and avoid claiming existing proof.

## Suggested outreach angle
Lead with a concise note about the growth round and ask whether the team is reviewing fan engagement programs around venue expansion, data partnerships, or commercial activation planning.

## Risk flags & things to verify
Verify: confirm the buyer owner, current sponsorship portfolio, timing for the expansion initiative, and whether any warm-path relationship should be used by a human reviewer before outreach.`;
}

function lastParams(): ClaudeParams {
  return claudeCreateMock.mock.calls.at(-1)?.[0] as ClaudeParams;
}

describe("generateImplementation relationship context", () => {
  beforeEach(() => {
    claudeCreateMock.mockReset();
    claudeCreateMock.mockResolvedValue({
      content: [{ type: "text", text: implementationMarkdown() }],
      usage: {
        input_tokens: 11,
        output_tokens: 12,
        cache_read_input_tokens: 13,
        cache_creation_input_tokens: 14,
      },
    });
  });

  it("keeps prompts byte-identical when relationship context is omitted", async () => {
    await generateImplementation({ strategyMd: "Strategy content", signal });
    const withoutField = lastParams();

    claudeCreateMock.mockClear();

    await generateImplementation({ strategyMd: "Strategy content", signal, relationshipContext: null });
    const withNull = lastParams();

    expect(withNull.system).toEqual(withoutField.system);
    expect(withNull.messages).toEqual(withoutField.messages);
    expect(withNull.system.map((block) => block.text)).not.toContain(
      IMPLEMENTATION_RELATIONSHIP_CONTEXT_RULE
    );
    expect(withNull.messages[0].content).not.toContain("RELATIONSHIP_CONTEXT");
  });

  it("appends the relationship block and conditional rule when context is present", async () => {
    const run = await generateImplementation({
      strategyMd: "Strategy content",
      signal,
      relationshipContext,
    });

    const params = lastParams();
    expect(params.system.map((block) => block.text)).toContain(
      IMPLEMENTATION_RELATIONSHIP_CONTEXT_RULE
    );
    expect(params.messages[0].content).toContain("RELATIONSHIP_CONTEXT");
    expect(params.messages[0].content).toContain("Jane Smith, Chief Marketing Officer");
    expect(run.relationship_context_engaged).toBe(true);
    expect(run.relationship_context_path_ids).toEqual(["path-1"]);
    expect(run.relationship_context_edge_ids).toEqual(["rel-1"]);
  });
});
