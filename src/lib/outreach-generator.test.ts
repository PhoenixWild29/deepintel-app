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
    throw new Error("outreach-generator tests do not read from Supabase");
  }),
}));

import {
  generateOutreach,
  OUTREACH_RELATIONSHIP_CONTEXT_RULE,
  OUTREACH_VERBATIM_SYSTEM_PROMPT,
} from "@/lib/outreach-generator";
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

function outreachMarkdown(): string {
  return `## Subject
Acme Sports growth planning

## Body
Hi Jane,

Saw the Acme Sports growth round and the focus on stadium experience expansion. SportsBiz helps teams evaluate fan engagement programs, commercial activation planning, and privacy-aware data partnerships without turning a first conversation into a broad platform pitch. If expansion planning is active, I would value a short conversation about where the team is reviewing new programs and what needs proof before budget is committed.

Best,
SportsBiz`;
}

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

describe("generateOutreach relationship context", () => {
  beforeEach(() => {
    claudeCreateMock.mockReset();
    claudeCreateMock.mockResolvedValue({
      content: [{ type: "text", text: outreachMarkdown() }],
      usage: {
        input_tokens: 21,
        output_tokens: 22,
        cache_read_input_tokens: 23,
        cache_creation_input_tokens: 24,
      },
    });
  });

  it("keeps the locked outreach prompt in sync with the prototype spec", () => {
    expect(
      firstBlockquoteAfter(
        "Strategic_Revenue_Engine/Strategic_Revenue_Engine_Prototype_Spec.md",
        "## 3. The capability-grounding system prompt"
      )
    ).toBe(OUTREACH_VERBATIM_SYSTEM_PROMPT);
  });

  it("keeps prompts byte-identical when relationship context is omitted", async () => {
    await generateOutreach({
      strategyMd: "Strategy content",
      implementationMd: "Implementation content",
      signal,
    });
    const withoutField = lastParams();

    claudeCreateMock.mockClear();

    await generateOutreach({
      strategyMd: "Strategy content",
      implementationMd: "Implementation content",
      signal,
      relationshipContext: null,
    });
    const withNull = lastParams();

    expect(withNull.system).toEqual(withoutField.system);
    expect(withNull.messages).toEqual(withoutField.messages);
    expect(withNull.system.map((block) => block.text)).not.toContain(
      OUTREACH_RELATIONSHIP_CONTEXT_RULE
    );
    expect(withNull.messages[0].content).not.toContain("RELATIONSHIP_CONTEXT");
  });

  it("appends the relationship block and conditional rule when context is present", async () => {
    const run = await generateOutreach({
      strategyMd: "Strategy content",
      implementationMd: "Implementation content",
      signal,
      relationshipContext,
    });

    const params = lastParams();
    expect(params.system.map((block) => block.text)).toContain(
      OUTREACH_RELATIONSHIP_CONTEXT_RULE
    );
    expect(params.messages[0].content).toContain("RELATIONSHIP_CONTEXT");
    expect(params.messages[0].content).toContain("Jane Smith, Chief Marketing Officer");
    expect(run.relationship_context_engaged).toBe(true);
    expect(run.relationship_context_path_ids).toEqual(["path-1"]);
    expect(run.relationship_context_edge_ids).toEqual(["rel-1"]);
  });
});
