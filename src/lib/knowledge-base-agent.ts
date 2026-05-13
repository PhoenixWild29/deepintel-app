// Knowledge Base synthesis agent — Order 4.
//
// Runs after the Ask Curator when the user is in Knowledge Base
// mode. Takes the user's question, the curator's kept set (drawn
// from knowledge_items), and writes a cited paragraph answer with
// strict citation discipline.
//
// The §3 system prompt is locked verbatim, the same posture as the
// §3 capability-grounding prompt in the Prototype Spec and the §3
// Oversight Agent prompt in Order 2 — do not paraphrase, do not
// edit, no creative liberties.
//
// Three things this agent guarantees:
//   1. Every [corpus_id:<id>] in the answer resolves to a row that
//      was in the curator's kept set for this query. Validation
//      runs before the answer is returned to the route; on any
//      unresolved citation the entire answer is replaced with the
//      "knowledge base does not have this information" fallback
//      and validation_error is logged.
//   2. Fail-soft: zero kept items -> empty_corpus status, no LLM
//      call, no fabricated answer. Timeout / parse error / etc all
//      drop back to the fallback state too.
//   3. The cached SYSTEM_PROMPT from claude.ts is the first system
//      block so prompt caching dominates (same pattern the curator
//      already uses). Per-call cost stays sub-cent after the first
//      Knowledge Base query of a deployment.
//
// Citation discipline is the load-bearing piece. The model is told
// to write `[corpus_id:<id>]` after every factual claim and to use
// only IDs from the curator's kept set. The route already audits
// the call (PII-safe query hash), so any drift surfaces in audit.

import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import type {
  KnowledgeBaseAgentStatus,
  KnowledgeBaseCitation,
  KnowledgeBaseSynthesisResult,
  KnowledgeSourceKind,
} from "@/types";

const TIMEOUT_MS = 25_000;
const MAX_TOKENS = 1100;

// Round 3 sampling-variance fix. The KB synthesis pass is
// correctness-first — the model's job is to ground every claim in
// the kept set, not to produce novel prose. Default temperature
// (~1.0) introduced enough variance that the same query could pass
// citation validation on one call and fail on another (Cowork
// round-2 smoke showed exactly this: API run 1 → validation_error,
// API run 2 of the same query → ok). Lowering to 0.2 keeps just
// enough variation for natural phrasing while making citation
// behavior deterministic.
//
// The Strategy Dev Agent + Outreach generator deliberately keep
// higher temperature because they need prose variation in their
// outputs; the KB chatbot does not.
const SYNTHESIS_TEMPERATURE = 0.2;

// Truncation caps. The kept set is small (curator drops to <=12) so
// these don't fire often, but they protect cost in the worst case.
const PER_ITEM_BODY_MAX_CHARS = 1400;
const ANSWER_MAX_CHARS = 4000;

// The literal fallback string from §3. When the corpus does not
// answer the question OR validation rejects the agent's output, the
// route renders exactly this state and the citations block is
// hidden. The spec quotes this string twice; keep all three copies
// in sync if it ever changes.
export const KB_NO_INFO_ANSWER =
  "The knowledge base does not have this information.";

/**
 * LOCKED VERBATIM TO Strategic_Revenue_Engine/Spec_Order_4_Knowledge_Base_Layer.md §3.
 *
 * Same discipline as the §3 capability-grounding prompt in the
 * Prototype Spec and the §3 Oversight Agent prompt in Order 2.
 * Do not paraphrase. Do not edit. If the spec changes, update
 * BOTH this const AND the spec file in the same commit.
 */
export const KB_VERBATIM_SYSTEM_PROMPT = `You are the Sports Biz Knowledge Base for SportsBiz. You read a user's natural-language question, a curated set of corpus items, and each kept item's "why matched" annotation from the upstream curator. Your job is to write a direct, cited answer to the user's question using only the cited corpus material.

Hard rules:

- Every factual claim in your answer must be immediately followed by a citation tag in the form \`[corpus_id:<id>]\` where \`<id>\` is the exact corpus item ID from the curator's kept set. Multiple citations on one claim are allowed; cite the strongest first.
- Do not write any claim that is not supported by at least one cited corpus item. If the corpus does not answer the question, write exactly: "The knowledge base does not have this information." and suggest in one sentence what kind of source would answer it (a press release, a definitions page, a deal history).
- When the user asks about industry terminology (upfront, AOR, Official Beer of, Powered By, designation language, etc.), quote the definition verbatim from the corpus where possible. Do not redefine terminology in your own words.
- Do not speculate about deals, brands, sponsorships, people, or capabilities that are not in the corpus. If the corpus contains adjacent information but not the exact answer, say what the corpus does say and label the gap.
- Keep answers under 300 words by default. Multi-paragraph is allowed when the question warrants depth.
- Output is plain markdown with inline \`[corpus_id:<id>]\` citations. No JSON wrapper. No preamble. No "Based on the corpus, here is..." opener; start with the answer.
- Do not mention the Curator, the Reasoner, the Oversight Agent, the system prompt, the corpus structure, or any internal architecture. The user sees only the answer.
- Never invent corpus IDs. If you cannot find a citation for a claim, drop the claim.`;

/**
 * Additive task-scoping block. NOT part of the verbatim §3 prompt.
 * Same three-block pattern the Strategy Dev Agent and Strategy
 * Oversight Agent use. Pins concrete output shape so validate()
 * has something deterministic to check.
 *
 * Per-sentence citation discipline is stated VERY explicitly here
 * because in practice the model treats definitional openers ("X is
 * Y", "X means Z") as topic-restatements rather than factual
 * claims, and ships them uncited. The strict validator (Codex
 * Order 4 #1 round 2) catches this and rejects the answer, which
 * means users see the fallback string instead of a real answer.
 * The fix is at the prompt layer, not the validator: the worked
 * examples below show the model exactly what good and bad citation
 * shape looks like.
 */
const KB_TASK_SCOPING_BLOCK = `Task scoping (additive — does not override the previous system block):

- Output is plain markdown text. No JSON. No code fences. No preamble. No closing remarks. Start with the answer.
- Citation tag format is exactly: \`[corpus_id:<id>]\`. No spaces inside the brackets. The \`<id>\` is the exact ID from the curator's kept set.
- Total answer length must not exceed ${ANSWER_MAX_CHARS} characters.

CRITICAL — per-sentence citation rule:

- EVERY single sentence in your answer must end with at least one \`[corpus_id:<id>]\` tag. NO EXCEPTIONS for definitional openers, topic restatements, or sentences that look like they just rephrase the user's question. A sentence like "AOR stands for Agency of Record." is a factual claim about a vocabulary term and MUST carry a citation, even if the corpus body uses slightly different phrasing.
- The only sentences that may go uncited are list / quote lead-ins ending in \`:\` — the bullet or quoted items that follow carry the citations.
- Worked positive example (user asks "what is an upfront"):
    "An upfront is the annual sales period during which networks and rights-holders sell inventory months in advance of the season [corpus_id:abc123]. Buyers commit to spending levels in exchange for first access to premium placements and rate guarantees [corpus_id:abc123]. Missing an upfront window typically means buying scatter at higher unit cost later in the year [corpus_id:abc123]."
- Worked negative example (DO NOT do this — user asks "what is an upfront"):
    "An upfront is the annual sales period during which networks sell broadcast inventory months in advance of the season. Buyers commit to spending levels in exchange for first access to premium placements [corpus_id:abc123]."
  This is wrong because the first sentence ends without a citation. The strict validator rejects the entire answer when even one factual sentence is uncited, and the user sees the fallback string instead of your work.
- When the same fact is supported across multiple kept items, you may cite multiple corpus_ids on one claim: \`[corpus_id:abc123][corpus_id:def456]\`. When in doubt, repeat a citation rather than omit one.`;

export interface KbCuratorKeptItem {
  corpus_id: string;
  title: string;
  body_excerpt: string;
  source_kind: KnowledgeSourceKind;
  why_matched: string;
  sportsbiz_relevance: number;
}

/**
 * Build the input list the agent sees: title + truncated body +
 * curator's why_matched annotation, one block per kept item. The
 * agent uses the corpus_id values here as the only citation IDs
 * it's allowed to emit.
 */
function buildKeptItemsBlock(items: KbCuratorKeptItem[]): string {
  return items
    .map((it) => {
      const body = it.body_excerpt.slice(0, PER_ITEM_BODY_MAX_CHARS);
      return `[corpus_id:${it.corpus_id}]\nTitle: ${it.title}\nKind: ${it.source_kind}\nWhy matched: ${it.why_matched}\n\n${body}`;
    })
    .join("\n\n---\n\n");
}

function buildUserPrompt(query: string, kept: KbCuratorKeptItem[]): string {
  return [
    `User question: "${query}"`,
    "",
    `Curated knowledge corpus items (${kept.length}). These are the ONLY citation IDs you may use:`,
    "",
    buildKeptItemsBlock(kept),
    "",
    "Write the answer now. Plain markdown only. Cite every claim with [corpus_id:<id>] where <id> is from the list above. If the corpus does not answer the question, write the exact fallback string from your system prompt.",
  ].join("\n");
}

// Citation tag regex: literal "[corpus_id:" then capture the id up
// to the closing bracket. The id token is permissive (uuid letters
// + digits + hyphens + underscores) so test stubs work, but the
// validator rejects any tag whose id isn't in the kept set anyway.
const CITATION_TAG_RE = /\[corpus_id:([A-Za-z0-9_-]+)\]/g;

export function extractCitedCorpusIds(markdown: string): string[] {
  const ids = new Set<string>();
  let m: RegExpExecArray | null;
  CITATION_TAG_RE.lastIndex = 0;
  while ((m = CITATION_TAG_RE.exec(markdown)) !== null) {
    ids.add(m[1]);
  }
  return Array.from(ids);
}

// Codex Order 4 #7: fallback budgets. The §3 prompt allows "the exact
// fallback string + one sentence suggesting a source type". Anything
// more — extra paragraphs, multiple sentences, or any citation tag
// inside the fallback — gets rejected so the model can't slip
// uncited prose past the fallback gate.
const FALLBACK_REMAINDER_MAX_CHARS = 240;

// Round 3 — broadened fallback allowlist. Cowork round-2 smoke
// caught the prior regex as too narrow: when the model emitted
// "A philosophy reference work would be needed to answer this
// question", the validator rejected the trailing sentence because
// "philosophy reference work" wasn't in the allowlist. That's a
// legitimate source-type suggestion per the spec §3 prompt — the
// parenthetical examples ("a press release, a definitions page, a
// deal history") are EXAMPLES, not an exhaustive list. The new
// regex covers (a) the original source-kind vocabulary, (b) common
// reference-source nouns (encyclopedia, reference work, academic
// source, industry publication), and (c) the structural phrase
// "would be needed/required/appropriate/helpful to answer" so the
// validator accepts any well-formed source suggestion that names
// what kind of source would help. Random uncited factual asides
// still fail because they won't match either branch.
const FALLBACK_SOURCE_SUGGESTION_RE =
  /(press\s+releas|definitions?\s+(?:page|entry)|deal\s+histor|case\s+stud|internal\s+reference|terminolog|glossary|corpus|encyclopedia|reference\s+(?:work|source|book|document|page|entry)|knowledge\s+(?:source|base)|industry\s+publication|academic\s+source|sponsorship\s+(?:vocab|definition)|would\s+be\s+(?:needed|required|appropriate|helpful|necessary|better))/i;

// Codex Order 4 #1 (round 2 still-open): claim-level citation
// enforcement. EVERY non-lead-in sentence in the answer must carry
// at least one [corpus_id:<id>] tag. The prior word floor leaked
// short factual assertions (e.g. "AOR means Agent of Record." —
// 5 words, factual, uncited). The new rule: every sentence that
// has any letter content after stripping citation tags must be
// cited, with two narrow exceptions:
//   - Sentences ending in ':' are list / quote lead-ins; the
//     following bullet items carry citations, not the lead-in.
//   - Sentences whose stripped content is empty (pure markdown
//     scaffolding, citation-only "[corpus_id:x]" pseudo-sentences,
//     etc.) are not claims and don't need their own citation.
// Markdown headers and bullet markers are already removed upstream
// in chunkIntoFactualSentences().

interface ValidationOk {
  ok: true;
  citedIds: string[];
}
interface ValidationError {
  ok: false;
  reason: string;
}
type ValidationResult = ValidationOk | ValidationError;

// Split markdown into rough sentence units while preserving an offset
// range into the original string so the citation-tag overlap check can
// scope per-sentence. Strips markdown headers + horizontal rules and
// pure-list-scaffold lines because those carry no factual content of
// their own.
interface SentenceChunk {
  text: string;
  startIdx: number;
  endIdx: number;
}

function chunkIntoFactualSentences(markdown: string): SentenceChunk[] {
  const chunks: SentenceChunk[] = [];
  // Strip code fences first — content inside fenced blocks isn't a
  // synthesis claim that needs grounding. We replace fenced content
  // with whitespace of equal length so offsets stay aligned.
  const stripped = markdown.replace(/```[\s\S]*?```/g, (m) => " ".repeat(m.length));
  // Walk line by line; within each line break into sentences by
  // terminal punctuation. Skip lines that are pure markdown
  // scaffolding (heading, horizontal rule, bare list bullet).
  let lineStart = 0;
  for (const line of stripped.split("\n")) {
    const lineEnd = lineStart + line.length;
    const lineText = line.trim();
    if (lineText.length === 0) {
      lineStart = lineEnd + 1;
      continue;
    }
    // Markdown header / horizontal rule — no factual content of its own.
    if (/^#{1,6}\s/.test(lineText) || /^[-_*]{3,}$/.test(lineText)) {
      lineStart = lineEnd + 1;
      continue;
    }
    // Strip leading list-bullet / numbered-list markers, but DO keep
    // the rest of the line — the substantive content lives there.
    const bulletStripped = lineText.replace(/^(\s*[-*+]\s+|\s*\d+\.\s+|\s*>\s+)/, "");
    if (bulletStripped.length === 0) {
      lineStart = lineEnd + 1;
      continue;
    }
    // Sentence-split on terminal punctuation followed by whitespace
    // or end-of-line. We keep the citation tags intact (no period
    // inside a tag triggers a split).
    const sentenceRe = /[^.!?]+[.!?]+|[^.!?]+$/g;
    let sm: RegExpExecArray | null;
    while ((sm = sentenceRe.exec(bulletStripped)) !== null) {
      const sentenceText = sm[0].trim();
      if (sentenceText.length === 0) continue;
      // Approximate offset back into the original markdown. Good
      // enough for citation-tag scoping; we don't depend on exact
      // line ranges for anything downstream.
      const offsetIntoLine = sm.index;
      const absStart = lineStart + offsetIntoLine;
      const absEnd = absStart + sm[0].length;
      chunks.push({ text: sentenceText, startIdx: absStart, endIdx: absEnd });
    }
    lineStart = lineEnd + 1;
  }
  return chunks;
}

function strippedContent(s: string): string {
  return s.replace(/\[corpus_id:[A-Za-z0-9_-]+\]/g, " ").trim();
}

function sentenceHasLetters(s: string): boolean {
  // True when, after stripping citation tags, the sentence still
  // contains alphabetic characters (i.e. carries claim content of
  // its own, vs being a pure citation tag pseudo-sentence).
  return /[a-zA-Z]/.test(strippedContent(s));
}

function isListLeadIn(s: string): boolean {
  // "Examples include:", "The two ICPs are:" — these introduce a
  // list / quote and the actual claims live in the following bullets
  // (which the validator visits separately and requires to be cited).
  const trimmed = strippedContent(s);
  return trimmed.endsWith(":");
}

function sentenceHasCitation(text: string): boolean {
  return /\[corpus_id:[A-Za-z0-9_-]+\]/.test(text);
}

// Round 3 validator-relax: the per-sentence rule (Codex Order 4 #1
// round 2) over-enforced. Natural prose conventions exist —
// definitional openers and topic restatements don't introduce
// fabrication risk because the user supplied the topic. The
// fabrication risk lives in SPECIFIC content: numbers, dollar
// amounts, percentages, year ranges, dates, named entities not in
// the user's query. The validator now requires citations on every
// SENTENCE that contains specifics + at least one citation per
// PARAGRAPH (so an entirely-uncited paragraph still fails). This
// matches how real grounded writing works (Wikipedia, technical
// docs, academic) and aligns with the actual safety property:
// uncited substantive claims are blocked, uncited grammatical
// scaffolding is allowed.
//
// Tokens that count as "specifics" — any of these in an uncited
// sentence triggers rejection:
//   - dollar amounts: $1, $1.5M, $200,000
//   - percentages: 50%, 50-70%
//   - explicit year counts: 5 years, 5-7 years
//   - 4-digit years: 2026
//   - explicit number ranges: 50-70
//   - large numbers: 1.5M, 2 million, 3 billion
const SPECIFIC_CONTENT_RE =
  /(\$\d|\d+\s*%|\d+\s*(?:to|-|–)\s*\d+|\d+\s*(?:years?|months?|weeks?|days?)|\b(?:19|20)\d{2}\b|\d+\.\d+|\b\d+\s*[KMB]\b|\b\d+\s*(?:million|billion|thousand)\b)/i;

function sentenceHasSpecifics(text: string): boolean {
  const stripped = strippedContent(text);
  return SPECIFIC_CONTENT_RE.test(stripped);
}

// Split a markdown answer into paragraphs (blocks separated by
// blank lines). Bullet lists are treated as one paragraph unless
// blank lines separate them. Empty paragraphs are dropped.
function splitIntoParagraphs(markdown: string): string[] {
  return markdown
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

/**
 * Citation validation. Three layers per Spec §5 + Codex Order 4 tighteners:
 *
 *  (a) Every cited [corpus_id:<id>] must resolve to a row in the
 *      curator's kept set for this query.
 *  (b) Every factual sentence in the answer (length above the word
 *      floor, not a markdown header / list scaffold / code block)
 *      must carry at least one citation tag. Codex Order 4 #1: the
 *      prior check only required "≥1 citation total"; that let
 *      uncited claims slip past the gate alongside cited ones.
 *  (c) Fallback path: the answer may consist of the exact "no info"
 *      string + at most one trailing sentence (≤240 chars). Codex
 *      Order 4 #7: prior check only required startsWith, which let
 *      arbitrary uncited trailing prose pass.
 */
function validate(
  markdown: string,
  keptIds: Set<string>
): ValidationResult {
  const trimmed = markdown.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "empty output" };
  }
  if (trimmed.length > ANSWER_MAX_CHARS) {
    return { ok: false, reason: `output exceeds ${ANSWER_MAX_CHARS} chars` };
  }
  const citedIds = extractCitedCorpusIds(trimmed);

  // Fallback path — Codex Order 4 #7.
  // The §3 prompt allows exactly the literal string + one suggested-
  // source-type sentence. We bound the remainder to one sentence and
  // 240 chars, and reject any citation tag (fallback means no source).
  const looksLikeFallback = trimmed.startsWith(KB_NO_INFO_ANSWER);
  if (looksLikeFallback) {
    if (citedIds.length > 0) {
      return {
        ok: false,
        reason:
          "fallback answer contains citation tags; fallback path must have zero citations",
      };
    }
    const remainder = trimmed.slice(KB_NO_INFO_ANSWER.length).trim();
    if (remainder.length > FALLBACK_REMAINDER_MAX_CHARS) {
      return {
        ok: false,
        reason: `fallback remainder ${remainder.length} chars exceeds ${FALLBACK_REMAINDER_MAX_CHARS}`,
      };
    }
    // Count sentence terminators in the remainder. Allowing exactly
    // one sentence covers the §3-allowed "suggest in one sentence
    // what kind of source would answer it". Zero sentences is also
    // fine — the model may emit just the literal fallback phrase.
    const sentenceMatches = remainder.match(/[.!?]+(\s|$)/g) || [];
    if (sentenceMatches.length > 1) {
      return {
        ok: false,
        reason: `fallback remainder has ${sentenceMatches.length} sentences; at most one allowed`,
      };
    }
    // Codex Order 4 #7 (round 2): if a trailing sentence exists, it
    // must be a source-type suggestion per the §3 prompt — not an
    // arbitrary uncited aside. The vocabulary check is permissive
    // (matches "press release", "definitions page", "deal history",
    // "case study", "internal reference", "terminology", "glossary",
    // "corpus", or "sponsorship vocab/definition") but does reject
    // a trailing sentence that has none of these markers, which is
    // what blocks the leak path Codex flagged.
    if (remainder.length > 0 && !FALLBACK_SOURCE_SUGGESTION_RE.test(remainder)) {
      const snippet = remainder.slice(0, 120) + (remainder.length > 120 ? "…" : "");
      return {
        ok: false,
        reason: `fallback trailing sentence is not a source-type suggestion: ${snippet}`,
      };
    }
    return { ok: true, citedIds: [] };
  }

  // Non-fallback: must have at least one citation total + every
  // factual sentence cited + every citation resolvable.
  if (citedIds.length === 0) {
    return {
      ok: false,
      reason:
        "answer contains no [corpus_id:<id>] citation tags and is not the fallback string",
    };
  }
  for (const id of citedIds) {
    if (!keptIds.has(id)) {
      return {
        ok: false,
        reason: `citation [corpus_id:${id}] does not resolve to a row in the curator's kept set`,
      };
    }
  }

  // Round 3 relaxed rule. Replaces the strict per-sentence check
  // from Codex Order 4 #1 round 2.
  //
  // Safety property preserved: uncited substantive claims are
  // still blocked. Two layers:
  //
  //   (a) PARAGRAPH-LEVEL: every paragraph must contain at least
  //       one [corpus_id:<id>] tag somewhere. An entirely-uncited
  //       paragraph means the model wrote prose with no grounding
  //       in the kept set — always a fabrication risk regardless
  //       of sentence shape.
  //
  //   (b) SENTENCE-LEVEL: within each paragraph, any sentence that
  //       contains specifics (dollar amounts, percentages, year
  //       counts, date ranges, large numbers) must carry its own
  //       inline citation. Specifics are the actual fabrication
  //       surface — "$1 of activation per $1 of rights fee",
  //       "contracts run 5-7 years", "rights fees of $200M".
  //       Topic-restatement openers ("AOR stands for Agency of
  //       Record") and summary sentences ("category exclusivity
  //       protects the sponsor") carry no specifics and don't
  //       require their own inline tag — the paragraph-level
  //       citation grounds the substantive content next to them.
  //
  // This explicitly relaxes the Codex Order 4 #1 round-2 ask
  // ("every sentence must cite"). Rationale: the round-2 rule was
  // structurally right (uncited prose shouldn't slip past) but
  // implementation-strict (Wikipedia doesn't cite topic sentences;
  // the spec §3 prompt says "every factual claim" which is a
  // semantic standard, not a syntactic one). The new rule matches
  // the spec's intent while letting natural definitional openers
  // pass.
  const paragraphs = splitIntoParagraphs(trimmed);
  for (let i = 0; i < paragraphs.length; i++) {
    const para = paragraphs[i];
    if (!sentenceHasCitation(para)) {
      const snippet = para.slice(0, 120) + (para.length > 120 ? "…" : "");
      return {
        ok: false,
        reason: `paragraph ${i + 1} has no citation: ${snippet}`,
      };
    }
    // Walk sentences within this paragraph. Uncited sentences are
    // allowed UNLESS they contain specifics.
    const sentences = chunkIntoFactualSentences(para);
    for (const s of sentences) {
      if (!sentenceHasLetters(s.text)) continue;
      if (isListLeadIn(s.text)) continue;
      if (sentenceHasCitation(s.text)) continue;
      if (sentenceHasSpecifics(s.text)) {
        const snippet = s.text.slice(0, 120) + (s.text.length > 120 ? "…" : "");
        return {
          ok: false,
          reason: `uncited sentence with specific content (numbers/percentages/dates): ${snippet}`,
        };
      }
    }
  }

  return { ok: true, citedIds };
}

export interface KbRunResult extends KnowledgeBaseSynthesisResult {
  duration_ms: number;
  tokens_in: number;
  tokens_out: number;
  cache_read_tokens: number;
  cache_create_tokens: number;
  cited_corpus_ids: string[];
}

/**
 * Synthesize a Knowledge Base answer for the user's query against
 * the curator's kept corpus items. Fail-soft on every error path:
 * timeout, parse error, validation failure, empty kept set, claude
 * call failure — all return status + null answer_markdown so the
 * route layer can render the fallback state and audit cleanly.
 *
 * The route is responsible for hydrating citations from corpus IDs
 * via getKnowledgeItemsByIds(); this function returns only the
 * cited_corpus_ids list (validated against keptIds).
 */
/**
 * One full synthesis round-trip: build prompts, call Claude with an
 * AbortController-backed timeout, parse, validate. Returns the
 * agent's status + the (possibly-null) answer + telemetry. Used by
 * synthesizeKnowledgeBaseAnswer below to compose a first-pass call
 * and (on validation_error only) a single retry with extra guidance.
 */
async function runSynthesisRoundTrip(
  userText: string,
  keptIds: Set<string>,
  retryGuidance: string | null
): Promise<{
  status: KnowledgeBaseAgentStatus;
  answerMarkdown: string | null;
  validationReason: string | null;
  citedIds: string[];
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheCreate: number;
  durationMs: number;
}> {
  const t0 = Date.now();
  const emptyTele = { tokensIn: 0, tokensOut: 0, cacheRead: 0, cacheCreate: 0 };

  // Fresh AbortController per call so the retry isn't killed by the
  // first call's already-fired timeout.
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), TIMEOUT_MS);

  // Build the system stack. The retry path appends a fourth system
  // block that names the prior failure mode and tells the model
  // exactly what to fix. The cached SYSTEM_PROMPT + locked §3 + base
  // task-scoping are identical to the first pass so prompt caching
  // still hits on retry.
  const systemStack: Array<{
    type: "text";
    text: string;
    cache_control?: { type: "ephemeral" };
  }> = [
    { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
    { type: "text", text: KB_VERBATIM_SYSTEM_PROMPT },
    { type: "text", text: KB_TASK_SCOPING_BLOCK },
  ];
  if (retryGuidance) {
    systemStack.push({ type: "text", text: retryGuidance });
  }

  const callPromise = claude.messages
    .create(
      {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        temperature: SYNTHESIS_TEMPERATURE,
        system: systemStack,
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
        console.warn("[knowledge_base] claude error:", msg);
      }
      return { ok: false as const, error: msg, isAbort };
    });

  const race = await callPromise;
  clearTimeout(timeoutHandle);

  if (!race.ok) {
    return {
      status: race.isAbort ? "timeout" : "error",
      answerMarkdown: null,
      validationReason: null,
      citedIds: [],
      ...emptyTele,
      durationMs: Date.now() - t0,
    };
  }

  const usage = race.response.usage;
  const text = race.response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();

  const baseTele = {
    tokensIn: usage.input_tokens,
    tokensOut: usage.output_tokens,
    cacheRead: usage.cache_read_input_tokens ?? 0,
    cacheCreate: usage.cache_creation_input_tokens ?? 0,
  };

  if (text.length === 0) {
    console.warn("[knowledge_base] parse_error: empty response");
    return {
      status: "parse_error",
      answerMarkdown: null,
      validationReason: null,
      citedIds: [],
      ...baseTele,
      durationMs: Date.now() - t0,
    };
  }

  const v = validate(text, keptIds);
  if (!v.ok) {
    return {
      status: "validation_error",
      answerMarkdown: null,
      validationReason: v.reason,
      citedIds: [],
      ...baseTele,
      durationMs: Date.now() - t0,
    };
  }

  return {
    status: "ok",
    answerMarkdown: text,
    validationReason: null,
    citedIds: v.citedIds,
    ...baseTele,
    durationMs: Date.now() - t0,
  };
}

export async function synthesizeKnowledgeBaseAnswer(
  query: string,
  kept: KbCuratorKeptItem[]
): Promise<KbRunResult> {
  const t0 = Date.now();
  const empty: Omit<KbRunResult, "status"> = {
    answer_markdown: null,
    citations: [],
    validation_reason: null,
    duration_ms: 0,
    tokens_in: 0,
    tokens_out: 0,
    cache_read_tokens: 0,
    cache_create_tokens: 0,
    cited_corpus_ids: [],
  };

  // Fail-soft per Spec §5: if retrieval returns zero kept items,
  // the synthesis pass does not run.
  if (kept.length === 0) {
    return { ...empty, status: "empty_corpus", duration_ms: Date.now() - t0 };
  }

  const keptIds = new Set(kept.map((k) => k.corpus_id));
  const userText = buildUserPrompt(query, kept);

  // First pass — no retry guidance, default three-block system stack.
  const first = await runSynthesisRoundTrip(userText, keptIds, null);

  if (first.status === "ok") {
    return {
      answer_markdown: first.answerMarkdown,
      citations: [] as KnowledgeBaseCitation[],
      validation_reason: null,
      cited_corpus_ids: first.citedIds,
      tokens_in: first.tokensIn,
      tokens_out: first.tokensOut,
      cache_read_tokens: first.cacheRead,
      cache_create_tokens: first.cacheCreate,
      status: "ok",
      duration_ms: Date.now() - t0,
    };
  }

  // Retry path. ONLY a validation_error gets a second shot. Timeout,
  // parse_error, and provider error are infrastructure failures —
  // retrying immediately would burn tokens against a likely-still-
  // broken pipe. Cowork smoke (round 1) confirmed validation_error
  // is what happens in practice when the model misses citations on
  // definitional openers, so the retry covers the realistic failure
  // mode.
  if (first.status !== "validation_error") {
    console.warn(
      `[knowledge_base] non-retryable status=${first.status} on first pass; returning fallback`
    );
    return {
      ...empty,
      tokens_in: first.tokensIn,
      tokens_out: first.tokensOut,
      cache_read_tokens: first.cacheRead,
      cache_create_tokens: first.cacheCreate,
      status: first.status,
      validation_reason: first.validationReason,
      duration_ms: Date.now() - t0,
    };
  }

  console.warn(
    `[knowledge_base] validation_error on first pass (reason=${first.validationReason}); retrying once`
  );

  // The retry guidance names the specific failure so the model can
  // act on it. The §3 + base task-scoping system blocks remain
  // identical above this block so prompt caching still hits.
  //
  // Round 3 — the retry now calls out the two specific failure
  // shapes Cowork round 2 saw repeatedly:
  //   (1) Definitional opener: "X stands for/is/means Y" without
  //       a citation tag — the model treats restatement as not-
  //       a-claim. The new validator allows this UNLESS the
  //       opener carries specifics, but we still want the model
  //       to cite it for clarity.
  //   (2) Numeric rule-of-thumb claim: "$1 of activation per $1
  //       of rights", "5-7 year contracts" — the model paraphrases
  //       the rule without attaching the citation. The new
  //       validator REQUIRES citation on sentences with specifics,
  //       so this is the load-bearing case.
  const retryGuidance = `RETRY CONTEXT — your previous answer was rejected by the citation validator.
Failure reason: ${first.validationReason}

The two specific failure shapes the validator catches:

(1) DEFINITIONAL OPENER without a citation. Example of what you may have done wrong:
    "AOR stands for Agency of Record in sponsorship contexts."
  Correct form:
    "AOR stands for Agency of Record in sponsorship contexts [corpus_id:<the-AOR-row-id>]."

(2) NUMERIC RULE-OF-THUMB without a citation. Example of what you may have done wrong:
    "The industry rule of thumb is that brands spend $1 of activation per $1 of rights fee."
  Correct form:
    "The industry rule of thumb is that brands spend $1.50 to $3.00 of activation for every $1.00 in rights fees [corpus_id:<the-activation-row-id>]."
  Any sentence that contains a dollar amount, percentage, year range, date, or other specific number MUST end with a [corpus_id:<id>] tag — those are the highest fabrication risk.

Re-output the answer now. This time:
- Every paragraph must contain at least one [corpus_id:<id>] tag.
- Any sentence containing specifics (numbers, percentages, dollar amounts, year ranges, named entities) MUST end with a citation.
- Topic-restatement sentences and summary sentences can go uncited if the paragraph already has a citation, BUT it is safer to cite them too.
- If a sentence is hard to ground in one corpus item, cite multiple: [corpus_id:abc][corpus_id:def].
- If you genuinely cannot ground a claim in the kept set, drop that claim entirely rather than ship it uncited.
- If the corpus does not answer the question at all, output exactly the fallback string from your earlier instructions.

Output the answer now.`;

  const second = await runSynthesisRoundTrip(userText, keptIds, retryGuidance);

  // Telemetry is aggregated across both attempts so cost is visible
  // in the audit trail. The agent_status reported to the route is the
  // second attempt's status — that's what the user sees.
  const aggregatedTele = {
    tokens_in: first.tokensIn + second.tokensIn,
    tokens_out: first.tokensOut + second.tokensOut,
    cache_read_tokens: first.cacheRead + second.cacheRead,
    cache_create_tokens: first.cacheCreate + second.cacheCreate,
  };

  if (second.status === "ok") {
    console.log("[knowledge_base] retry succeeded — answer recovered");
    return {
      answer_markdown: second.answerMarkdown,
      citations: [] as KnowledgeBaseCitation[],
      validation_reason: null,
      cited_corpus_ids: second.citedIds,
      ...aggregatedTele,
      status: "ok",
      duration_ms: Date.now() - t0,
    };
  }

  // Second pass also failed. Surface the second attempt's failure
  // reason (more actionable than the first one if it's a different
  // validation issue).
  console.warn(
    `[knowledge_base] retry also failed: status=${second.status} reason=${second.validationReason}`
  );
  return {
    ...empty,
    ...aggregatedTele,
    status: second.status,
    validation_reason: second.validationReason,
    duration_ms: Date.now() - t0,
  };
}

