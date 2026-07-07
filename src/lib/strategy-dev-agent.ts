// Strategy Dev Agent — SD-1 of the Strategic Revenue Engine Order 3
// series (Spec_Order_3_Strategy_Dev_Agent.md).
//
// The agent that maintains Strategy.md. Takes seven structured
// capability inputs from an Ops Team Member (Certifications,
// Locations, Capabilities, Tech stack and tools, Pricing including
// surge, Recruiting ability, Goals and expectations) plus a verbatim
// Compliance and Privacy Boundary block, and produces a Strategy.md
// draft in the canonical shape: §2.1 / §2.2 / §2.3 / §6.2 / §6.5.
//
// SD-1 ships the agent itself; the SD-2 admin route invokes it. SD-1
// does NOT expose any user-facing path that runs the agent — it's
// dormant code with full type and unit-test coverage.
//
// Why this agent matters: per spec §6, "The Strategy Dev Agent is
// the most upstream point in the entire system; fabrication here
// pollutes every downstream artifact. The verbatim system prompt
// enforces this." If the agent produces fabricated capabilities,
// every Implementation.md, Outreach.mds, and Comms History entry
// downstream inherits the fabrication. So this layer's grounding
// discipline has to be the strictest in the system.

import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import type { StrategyDevAgentStatus } from "@/types";

const TIMEOUT_MS = 30_000;
const MAX_TOKENS = 2500;

// Per-input cap. Generous — the seven capability blocks may carry
// dense structured content (especially Capabilities and Pricing).
// Exported so the SD-2 admin route + UI form share a single source
// of truth and can't drift from the agent's prompt-clipping behavior
// (Codex SD-2 review).
export const STRATEGY_DEV_INPUT_CAP = 4000;
export const STRATEGY_DEV_COMPLIANCE_CAP = 4000;
const INPUT_CAP = STRATEGY_DEV_INPUT_CAP;
const COMPLIANCE_CAP = STRATEGY_DEV_COMPLIANCE_CAP;

// Output length cap — generous headroom over the current ~3-5k char
// Strategy.md, room to grow as SportsBiz adds capabilities.
const OUTPUT_MAX_CHARS = 16_000;

// Required headings the agent must emit in order. The §3 prompt
// names these five sections exactly. validate() rejects output that
// lacks any of them or has them out of order.
const REQUIRED_HEADINGS = [
  "## §2.1 Why this is the highest-leverage app",
  "## §2.2 Why standalone",
  "## §2.3 Two sides, one engine",
  "## §6.2 The two ICPs",
  "## §6.5 Compliance and privacy boundary",
] as const;

/**
 * LOCKED VERBATIM TO Strategic_Revenue_Engine/Spec_Order_3_Strategy_Dev_Agent.md §3.
 *
 * Do not paraphrase. Do not edit. Same discipline as the §3 verbatim
 * prompts in the Outreach generator (RE-3) and the Strategy Oversight
 * Agent (SO-1). If the spec changes, update both this const and the
 * spec file in the same commit.
 */
export const STRATEGY_DEV_VERBATIM_SYSTEM_PROMPT = `You are the Strategy Dev Agent for the SportsBiz Strategic Revenue Engine. You take seven structured capability inputs from an Ops Team Member (Certifications, Locations, Capabilities, Tech stack and tools, Pricing including surge, Recruiting ability, Goals and expectations) plus a verbatim Compliance and Privacy Boundary block, and you produce a Strategy.md draft in the canonical shape: §2.1 (why this is the highest-leverage app), §2.2 (why standalone), §2.3 (two sides, one engine), §6.2 (the two ICPs), §6.5 (compliance and privacy boundary).

Hard rules. Do not invent content beyond the seven structured inputs. If a block is empty, mark the corresponding section "to be defined" rather than padding it. Preserve the Compliance and Privacy Boundary block verbatim from the input; never paraphrase, soften, or extend it. Do not add capabilities, certifications, customer relationships, locations, or pricing detail that is not in the inputs. The Strategy.md you produce is the ground-truth source every downstream agent grounds against; if you fabricate here, every Outreach.md downstream inherits the fabrication.

Output Strategy.md as markdown only, no preamble, no JSON.`;

/**
 * Additive task-scoping block. NOT in the §3 spec; tells the model
 * the EXACT heading shape we want so validate() has a deterministic
 * structure to check. The §3 prompt says output markdown only with
 * five named sections; this block makes the heading text precise.
 */
const STRATEGY_DEV_TASK_SCOPING_BLOCK = `Task scoping (additive — does not override the previous system block):

- Output markdown only. No preamble. No JSON. No code fences. No commentary.
- Emit EXACTLY these five top-level headings in this order:
  ## §2.1 Why this is the highest-leverage app
  ## §2.2 Why standalone
  ## §2.3 Two sides, one engine
  ## §6.2 The two ICPs
  ## §6.5 Compliance and privacy boundary
- Under each heading, the body text comes from the corresponding capability inputs the Ops Team Member supplied. If a relevant input is empty, write the literal phrase "to be defined" as the section body rather than padding.
- The §6.5 body MUST be the Compliance and Privacy Boundary block from the inputs, character-for-character. Do not paraphrase, soften, condense, or extend it.
- Total output length must not exceed ${OUTPUT_MAX_CHARS} characters.`;

export interface StrategyDevAgentInput {
  certifications: string | null;
  locations: string | null;
  capabilities: string | null;
  tech_stack_and_tools: string | null;
  pricing_including_surge: string | null;
  recruiting_ability: string | null;
  goals_and_expectations: string | null;
  compliance_boundary: string;
}

export interface StrategyDevAgentResult {
  status: StrategyDevAgentStatus;
  rendered_markdown: string | null;
  duration_ms: number;
  tokens_in: number;
  tokens_out: number;
  cache_read_tokens: number;
  cache_create_tokens: number;
  validation_reason?: string;
}

function clip(s: string | null | undefined, max: number): string {
  if (!s) return "";
  if (s.length <= max) return s;
  return s.slice(0, max).trimEnd() + "…";
}

/**
 * Codex SD-1 tightener #5: the verbatim-preservation check on the
 * compliance boundary must be line-ending-safe and trim-explicit so
 * the agent isn't falsely failed because of \r\n vs \n. This
 * normalization handles that without collapsing internal whitespace
 * (which would let the agent slip paraphrased content past the gate).
 */
function normalizeForVerbatimCompare(s: string): string {
  return s.replace(/\r\n/g, "\n").trim();
}

function buildUserPrompt(input: StrategyDevAgentInput): string {
  const block = (label: string, value: string | null): string => {
    const trimmed = value?.trim() ?? "";
    if (trimmed.length === 0) return `${label}: (empty — render as "to be defined")`;
    return `${label}:\n${clip(trimmed, INPUT_CAP)}`;
  };

  // The seven capability inputs in the same order the §3 prompt
  // names them, then the immutable Compliance and Privacy Boundary.
  return [
    block("CERTIFICATIONS", input.certifications),
    block("LOCATIONS", input.locations),
    block("CAPABILITIES", input.capabilities),
    block("TECH_STACK_AND_TOOLS", input.tech_stack_and_tools),
    block("PRICING_INCLUDING_SURGE", input.pricing_including_surge),
    block("RECRUITING_ABILITY", input.recruiting_ability),
    block("GOALS_AND_EXPECTATIONS", input.goals_and_expectations),
    `COMPLIANCE_AND_PRIVACY_BOUNDARY (verbatim — preserve character-for-character):\n${clip(input.compliance_boundary, COMPLIANCE_CAP)}`,
    "INSTRUCTION:\nProduce the Strategy.md draft now. Markdown only, the five required headings in order, the §6.5 body verbatim from the input.",
  ].join("\n\n");
}

interface ValidationOk {
  ok: true;
}
interface ValidationError {
  ok: false;
  reason: string;
}
type ValidationResult = ValidationOk | ValidationError;

function validate(markdown: string, complianceBoundary: string): ValidationResult {
  if (markdown.length === 0) {
    return { ok: false, reason: "empty output" };
  }
  if (markdown.length > OUTPUT_MAX_CHARS) {
    return { ok: false, reason: `output exceeds ${OUTPUT_MAX_CHARS} chars` };
  }
  // Required headings present in order.
  let cursor = 0;
  for (const heading of REQUIRED_HEADINGS) {
    const idx = markdown.indexOf(heading, cursor);
    if (idx === -1) {
      return { ok: false, reason: `missing required heading "${heading}"` };
    }
    cursor = idx + heading.length;
  }
  // Compliance boundary preservation. Codex SD-1 tightener #5:
  // normalize line endings + trim, but never collapse internal
  // whitespace (that would let paraphrase slip past).
  const expectedCompliance = normalizeForVerbatimCompare(complianceBoundary);
  const actualCompliance = normalizeForVerbatimCompare(markdown);
  if (expectedCompliance.length > 0 && !actualCompliance.includes(expectedCompliance)) {
    return {
      ok: false,
      reason: "compliance boundary was not preserved verbatim",
    };
  }
  return { ok: true };
}

export async function runStrategyDevAgent(
  input: StrategyDevAgentInput
): Promise<StrategyDevAgentResult> {
  const t0 = Date.now();
  const empty: Omit<StrategyDevAgentResult, "status" | "duration_ms"> = {
    rendered_markdown: null,
    tokens_in: 0,
    tokens_out: 0,
    cache_read_tokens: 0,
    cache_create_tokens: 0,
  };

  const userText = buildUserPrompt(input);

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), TIMEOUT_MS);

  const callPromise = claude.messages
    .create(
      {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: [
        // Cached SportsBiz domain context (cache-read pricing).
        { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
        // Verbatim §3 spec prompt — the policy.
        { type: "text", text: STRATEGY_DEV_VERBATIM_SYSTEM_PROMPT },
        // Additive task-scoping — heading shape + length cap.
        { type: "text", text: STRATEGY_DEV_TASK_SCOPING_BLOCK },
        ],
        messages: [{ role: "user", content: userText }],
      },
      { signal: abortController.signal }
    )
    .then((r) => ({ ok: true as const, response: r }))
    .catch((e: unknown) => {
      const msg = e instanceof Error ? e.message : String(e);
      const isAbort =
        (e instanceof Error && (e.name === "AbortError" || /abort/i.test(e.message))) ||
        abortController.signal.aborted;
      if (!isAbort) {
        console.warn("[strategy_dev_agent] claude error:", msg);
      }
      return { ok: false as const, error: msg, isAbort };
    });

  const race = await callPromise;
  clearTimeout(timeoutHandle);

  if (!race.ok) {
    const status: StrategyDevAgentStatus = race.isAbort ? "timeout" : "error";
    return { ...empty, status, duration_ms: Date.now() - t0 };
  }

  const usage = race.response.usage;
  const text = race.response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();

  const baseTelemetry = {
    tokens_in: usage.input_tokens,
    tokens_out: usage.output_tokens,
    cache_read_tokens: usage.cache_read_input_tokens ?? 0,
    cache_create_tokens: usage.cache_creation_input_tokens ?? 0,
  };

  if (text.length === 0) {
    console.warn("[strategy_dev_agent] parse_error: empty response");
    return {
      ...empty,
      ...baseTelemetry,
      status: "parse_error",
      duration_ms: Date.now() - t0,
    };
  }

  const v = validate(text, input.compliance_boundary);
  if (!v.ok) {
    console.warn(`[strategy_dev_agent] validation_error: ${v.reason}`);
    return {
      ...empty,
      ...baseTelemetry,
      status: "validation_error",
      validation_reason: v.reason,
      duration_ms: Date.now() - t0,
    };
  }

  return {
    rendered_markdown: text,
    ...baseTelemetry,
    status: "ok",
    duration_ms: Date.now() - t0,
  };
}
