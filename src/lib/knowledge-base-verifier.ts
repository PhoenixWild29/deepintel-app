// Knowledge Base verification agent — Order 4.5.
//
// Second-pass LLM gate that runs downstream of the strict per-sentence
// citation validator in knowledge-base-agent.ts. Its job is to catch
// citation-discipline failures the regex splitter cannot detect:
//   - Run-on sentences hiding an uncited factual claim behind a later
//     citation (e.g. "The lead is Dr. Smith oversees revenue [x]" —
//     two claims, only one cited).
//   - Abbreviation-merge leaks where a sentence ending in "Inc.",
//     "Dr.", "etc.", "U.S." merges with the following cited sentence
//     and the earlier claim slips through validation.
//
// Architecture posture is identical to the Order 2 Strategy Oversight
// Agent and the Order 3 Strategy Dev Agent:
//   - Locked verbatim §6 system prompt from
//     Spec_Order_4_Knowledge_Base_Layer.md.
//   - Three-block prompt stack: cached SYSTEM_PROMPT + verbatim §6 +
//     additive task-scoping. The cached prefix shares with the
//     synthesis agent so verifier calls bill at cache-read pricing
//     after the first call of a deployment.
//   - Separate AbortController-backed Claude call with its own
//     timeout window.
//   - Structured JSON output { verdict, uncited_claims? }.
//   - Fail-soft: timeout / parse error / provider error degrade
//     gracefully — the upstream strict validator was the primary gate,
//     so the answer ships and the verifier degradation is logged for
//     audit only.
//
// Temperature is 0 — verification must be deterministic. The model is
// classifying citation presence, not generating prose.

import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import type { KbVerifierStatus } from "@/types";
import type { KbCuratorKeptItem } from "./knowledge-base-agent";

const VERIFIER_TIMEOUT_MS = 20_000;
const VERIFIER_MAX_TOKENS = 600;
const VERIFIER_TEMPERATURE = 0;
const ANSWER_FORWARD_MAX_CHARS = 6000;
const UNCITED_CLAIM_TEXT_MAX = 120;
const UNCITED_CLAIMS_MAX_ENTRIES = 10;

/**
 * LOCKED VERBATIM TO Spec_Order_4_Knowledge_Base_Layer.md §6.
 *
 * Same discipline as the §3 synthesis prompt and the §3 Oversight
 * Agent prompt in Order 2. Do not paraphrase. Do not edit. If the
 * spec changes, update BOTH this const AND the spec file in the
 * same commit.
 */
export const KB_VERIFIER_VERBATIM_SYSTEM_PROMPT = `You are the Sports Biz Knowledge Base verification agent for SportsBiz. You read a candidate answer that another agent produced and the curated set of corpus item IDs that answer was supposed to ground in. Your job is to decide whether every factual claim in the candidate answer is immediately followed by a resolving \`[corpus_id:<id>]\` citation tag whose id is in the kept set.

Hard rules:

- A factual claim is any sentence or clause that asserts a fact about the world — a definition, a numerical figure, a deal, a relationship, a date, a quoted phrase, an event, a vocabulary equivalence. Topic restatements that merely echo the user's question without asserting new information, list lead-ins ending in \`:\`, and meta sentences about the corpus are not factual claims.
- A claim is cited when a \`[corpus_id:<id>]\` tag with an ID from the provided kept set appears immediately after the claim, before the next claim begins. A citation that comes one or more sentences later does NOT cover an earlier claim. The citation must be immediate.
- Run-on sentences that contain multiple independent factual claims joined by abbreviation periods (Dr., Inc., etc., U.S., e.g.) or by commas without coordinating conjunctions must have an inline \`[corpus_id:<id>]\` covering each claim. The trailing citation on the final clause does NOT retroactively cover the earlier clauses.
- The exact fallback string "The knowledge base does not have this information." plus at most one trailing sentence suggesting a source type is allowed without citations. Anything else without citations is an uncited claim.
- A citation whose ID is not in the provided kept set does not cite the claim it follows. Treat the claim as uncited.
- Output STRICT JSON only — no prose, no markdown, no code fence. Two valid shapes:
  - \`{"verdict": "ok"}\` when every factual claim is properly cited.
  - \`{"verdict": "uncited_claim", "uncited_claims": ["<truncated text of each uncited claim, max 120 chars each, max 10 entries>"]}\` when one or more factual claims lack an immediate citation.
- Do not propose rewrites. Do not suggest citations. Do not explain. Your only output is the verdict object.
- Never invent corpus IDs. Only the IDs in the kept set count toward valid citation.`;

/**
 * Additive task-scoping block. NOT part of the verbatim §6 prompt.
 * Same three-block pattern as the synthesis agent. Pins the
 * input shape and reiterates the JSON-only output contract so
 * parseVerifierResponse has something deterministic to validate.
 */
const KB_VERIFIER_TASK_SCOPING_BLOCK = `Task scoping (additive — does not override the verbatim §6 block above):

- The next user message contains two sections. KEPT_CORPUS_IDS lists every corpus_id you may treat as a valid citation. ANSWER is the candidate answer text to evaluate.
- Walk the answer sentence by sentence. For each sentence that contains factual claim content, check whether at least one \`[corpus_id:<id>]\` tag from the kept set sits inside that sentence. Sentences whose stripped content is empty (citation-tag-only, punctuation-only) are not claims. Sentences ending in \`:\` are list lead-ins; skip them — the bullet items that follow carry their own citations.
- When a sentence appears to contain multiple independent factual clauses joined by an abbreviation period (Dr., Inc., etc., U.S., e.g.), evaluate each clause independently. The clause is cited only when a \`[corpus_id:<id>]\` tag appears within or immediately at the end of that clause, before the next clause begins.
- Uncited claim entries in the output must be the trimmed text of the offending clause or sentence, truncated at 120 characters with an ellipsis if longer. Maximum 10 entries; if more exist, include the first 10 and stop.
- Output exactly one JSON object. No code fence. No preamble. No explanation. The first character of your response must be \`{\` and the last must be \`}\`.`;

export interface KbVerifierResult {
  status: KbVerifierStatus;
  uncited_claims: string[];
  duration_ms: number;
  tokens_in: number;
  tokens_out: number;
  cache_read_tokens: number;
  cache_create_tokens: number;
}

function buildVerifierUserPrompt(answer: string, keptIds: string[]): string {
  const truncatedAnswer =
    answer.length > ANSWER_FORWARD_MAX_CHARS
      ? answer.slice(0, ANSWER_FORWARD_MAX_CHARS) + "…"
      : answer;
  return [
    "KEPT_CORPUS_IDS (these are the only valid citation IDs):",
    keptIds.map((id) => `- ${id}`).join("\n"),
    "",
    "ANSWER:",
    truncatedAnswer,
    "",
    "Emit the verdict object now. STRICT JSON only.",
  ].join("\n");
}

interface ParseOk {
  ok: true;
  verdict: "ok" | "uncited_claim";
  uncitedClaims: string[];
}
interface ParseError {
  ok: false;
  reason: string;
}
type ParseResult = ParseOk | ParseError;

function parseVerifierResponse(text: string): ParseResult {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return { ok: false, reason: "verifier returned non-JSON" };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonMatch[0]);
  } catch (e) {
    return {
      ok: false,
      reason: `verifier emitted invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: "verifier response is not a JSON object" };
  }
  const obj = parsed as Record<string, unknown>;
  const verdict = obj.verdict;
  if (verdict === "ok") {
    return { ok: true, verdict: "ok", uncitedClaims: [] };
  }
  if (verdict === "uncited_claim") {
    const rawClaims = Array.isArray(obj.uncited_claims) ? obj.uncited_claims : [];
    const claims: string[] = [];
    for (const c of rawClaims) {
      if (typeof c !== "string") continue;
      const trimmed = c.trim();
      if (trimmed.length === 0) continue;
      claims.push(
        trimmed.length > UNCITED_CLAIM_TEXT_MAX
          ? trimmed.slice(0, UNCITED_CLAIM_TEXT_MAX) + "…"
          : trimmed
      );
      if (claims.length >= UNCITED_CLAIMS_MAX_ENTRIES) break;
    }
    return { ok: true, verdict: "uncited_claim", uncitedClaims: claims };
  }
  return { ok: false, reason: `verifier returned unknown verdict: ${String(verdict)}` };
}

/**
 * Run the verification agent against a candidate Knowledge Base
 * answer. Returns the verifier's verdict plus telemetry. Fail-soft on
 * every infrastructure path (timeout, parse error, provider error)
 * so the upstream strict validator remains the primary gate.
 *
 * The empty-kept-set case ("not_run") is handled by the caller; the
 * verifier never runs when there are no valid citation IDs to check
 * against.
 */
export async function verifyKnowledgeBaseAnswer(
  answer: string,
  kept: KbCuratorKeptItem[]
): Promise<KbVerifierResult> {
  const t0 = Date.now();
  const emptyTele = {
    tokens_in: 0,
    tokens_out: 0,
    cache_read_tokens: 0,
    cache_create_tokens: 0,
  };

  if (kept.length === 0) {
    // Defensive — synthesis agent already returns empty_corpus and the
    // verifier never gets called in that path. Belt-and-suspenders.
    return { status: "not_run", uncited_claims: [], ...emptyTele, duration_ms: 0 };
  }

  const keptIds = kept.map((k) => k.corpus_id);
  const userText = buildVerifierUserPrompt(answer, keptIds);

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), VERIFIER_TIMEOUT_MS);

  const callPromise = claude.messages
    .create(
      {
        model: MODEL,
        max_tokens: VERIFIER_MAX_TOKENS,
        temperature: VERIFIER_TEMPERATURE,
        system: [
          { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
          { type: "text", text: KB_VERIFIER_VERBATIM_SYSTEM_PROMPT },
          { type: "text", text: KB_VERIFIER_TASK_SCOPING_BLOCK },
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
        console.warn("[kb_verifier] claude error:", msg);
      }
      return { ok: false as const, isAbort };
    });

  const race = await callPromise;
  clearTimeout(timeoutHandle);

  if (!race.ok) {
    return {
      status: race.isAbort ? "timeout" : "error",
      uncited_claims: [],
      ...emptyTele,
      duration_ms: Date.now() - t0,
    };
  }

  const usage = race.response.usage;
  const tele = {
    tokens_in: usage.input_tokens,
    tokens_out: usage.output_tokens,
    cache_read_tokens: usage.cache_read_input_tokens ?? 0,
    cache_create_tokens: usage.cache_creation_input_tokens ?? 0,
  };

  const text = race.response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();

  const parsed = parseVerifierResponse(text);
  if (!parsed.ok) {
    console.warn(
      `[kb_verifier] parse_error: ${parsed.reason}; raw=${text.slice(0, 200)}`
    );
    return {
      status: "parse_error",
      uncited_claims: [],
      ...tele,
      duration_ms: Date.now() - t0,
    };
  }

  return {
    status: parsed.verdict === "ok" ? "ok" : "uncited_claim",
    uncited_claims: parsed.uncitedClaims,
    ...tele,
    duration_ms: Date.now() - t0,
  };
}
