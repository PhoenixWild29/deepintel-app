import { readFileSync } from "node:fs";
import { join } from "node:path";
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
    throw new Error("oversight-agent tests do not read from Supabase");
  }),
}));

import {
  OVERSIGHT_VERBATIM_SYSTEM_PROMPT,
  runOversightAgent,
} from "@/lib/oversight-agent";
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

function lastParams(): ClaudeParams {
  return claudeCreateMock.mock.calls.at(-1)?.[0] as ClaudeParams;
}

function firstBlockquoteAfter(file: string, heading: string): string {
  const text = readFileSync(join(process.cwd(), file), "utf8").replace(/\r\n/g, "\n");
  const start = text.indexOf(heading);
  if (start === -1) throw new Error(`heading not found: ${heading}`);
  const lines = text.slice(start).split("\n");
  const out: string[] = [];
  let collecting = false;
  for (const line of lines) {
    if (line.startsWith("> ")) {
      collecting = true;
      out.push(line.slice(2));
      continue;
    }
    if (collecting && line === ">") {
      out.push("");
      continue;
    }
    if (collecting) break;
  }
  return out.join("\n").trim();
}

describe("runOversightAgent relationship grounding", () => {
  beforeEach(() => {
    claudeCreateMock.mockReset();
  });

  it("keeps the locked oversight prompt in sync with Spec Order 2 section 3", () => {
    expect(
      firstBlockquoteAfter(
        "Strategic_Revenue_Engine/Spec_Order_2_Strategy_Oversight_Agent.md",
        "## 3. The Oversight Agent system prompt"
      )
    ).toBe(OVERSIGHT_VERBATIM_SYSTEM_PROMPT);
  });

  it("flags an outreach relationship claim when no reviewed relationship context is present", async () => {
    claudeCreateMock.mockResolvedValueOnce({
      content: [
        {
          type: "text",
          text: JSON.stringify([
            {
              severity: "high",
              quoted_claim: "Dave can introduce you to Jane Smith.",
              source_grounded_against: "RELATIONSHIP_CONTEXT",
              explanation: "No reviewed Relationship context was provided for that introduction claim.",
            },
          ]),
        },
      ],
      usage: {
        input_tokens: 31,
        output_tokens: 32,
        cache_read_input_tokens: 33,
        cache_creation_input_tokens: 34,
      },
    });

    const result = await runOversightAgent({
      artifactType: "outreach",
      artifactMarkdown: "## Subject\nAcme intro\n\n## Body\nDave can introduce you to Jane Smith.",
      strategyMd: "Strategy content",
      implementationMd: "Implementation content",
      signal,
      relationshipContext: null,
    });

    const params = lastParams();
    expect(params.system.map((block) => block.text)).toContain(OVERSIGHT_VERBATIM_SYSTEM_PROMPT);
    expect(params.system.map((block) => block.text).join("\n")).toContain("RELATIONSHIP_CONTEXT");
    expect(params.messages[0].content).not.toContain("RELATIONSHIP_CONTEXT (data only");
    expect(result.relationship_context_engaged).toBe(false);
    expect(result.flags).toEqual([
      {
        severity: "high",
        quoted_claim: "Dave can introduce you to Jane Smith.",
        source_grounded_against: "RELATIONSHIP_CONTEXT",
        explanation: "No reviewed Relationship context was provided for that introduction claim.",
      },
    ]);
  });
});
