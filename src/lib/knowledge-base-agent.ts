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
import { verifyKnowledgeBaseAnswer } from "./knowledge-base-verifier";
import type {
  KbVerifierStatus,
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

// Round 3 broadened the vocabulary list to cover encyclopedia /
// reference work / academic source / industry publication so the
// model's natural fallback suggestions (e.g. "A philosophy
// reference work would be needed") pass. Codex round-3 review
// flagged a structural-phrase branch (`would be (needed|required|
// appropriate|helpful|necessary|better)`) I'd added alongside as
// too permissive — it would have approved arbitrary trailing
// prose like "A bull would be appropriate." Dropping that branch;
// keeping only the source-noun vocabulary list.
//
// Coverage check: a trailing sentence must name a source type
// from this list. If the model emits a legitimate source
// suggestion that doesn't use one of these nouns (rare, given
// the prompt's parenthetical examples), the validator rejects
// and the UI shows the bare fallback string without the
// suggestion sentence. That's a worse UX than ideal but it
// preserves the spec safety property: only well-formed source
// suggestions pass, not arbitrary uncited prose.
const FALLBACK_SOURCE_SUGGESTION_RE =
  /(press\s+releas|definitions?\s+(?:page|entry)|deal\s+histor|case\s+stud|internal\s+reference|terminolog|glossary|corpus|encyclopedia|reference\s+(?:work|source|book|document|page|entry)|knowledge\s+(?:source|base)|industry\s+publication|academic\s+source|sponsorship\s+(?:vocab|definition))/i;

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

// Split markdown into rough sentence units. Strips markdown headers
// + horizontal rules and pure-list-scaffold lines because those carry
// no factual content of their own. We previously tracked offset
// ranges into the original string for per-sentence citation overlap
// scoping; the validator now checks the sentence text directly via
// sentenceHasCitation(), so offsets are unused and removed (Codex
// round-3 important #4).

// Abbreviation handling — two tiers, conditional suppression in each.
// ============================================================================
// FUNDAMENTAL TRADE-OFF (read this before tightening anything):
//
// The model can emit four lexically-similar shapes that the splitter
// must distinguish, but two pairs are LEXICALLY IDENTICAL — the
// difference between them is purely semantic (what the model meant),
// not structural. No heuristic operating on the raw text can tell
// them apart:
//
//   Row | Input                                            | What it means
//   ----|--------------------------------------------------|---------------------------
//    1  | "Foo Inc. is widely used [x]"                    | one cited claim, mid-sentence abbrev
//    2  | "The U.S. Treasury reports [x]"                  | one cited claim, mid-sentence abbrev
//    3  | "This is about etc. it also claims Y [x]"        | run-on, two claims; first leaks
//    4  | "The lead is Dr. Smith oversees revenue [x]"     | run-on, two claims; first leaks
//
// Rows 1 and 3 share the shape "{words} {abbrev}. {lowercase}..."
// Rows 2 and 4 share the shape "{words} {abbrev}. {uppercase}..."
//
// Any splitter design must pick its tradeoff among four cells:
//
//   Strategy                          | Row 1     | Row 2     | Row 3     | Row 4
//   ----------------------------------|-----------|-----------|-----------|-----------
//   Suppress on lowercase             | merge ✓   | split ✗   | merge ✗   | split ✓
//                                     | (correct) | (false rj)| (LEAK)    | (correct)
//   Suppress on uppercase             | split ✗   | merge ✓   | split ✓   | merge ✗
//                                     | (false rj)| (correct) | (correct) | (LEAK)
//   Always split                      | split ✗   | split ✗   | split ✓   | split ✓
//                                     | (false rj)| (false rj)| (correct) | (correct)
//   Always suppress                   | merge ✓   | merge ✓   | merge ✗   | merge ✗
//                                     | (correct) | (correct) | (LEAK)    | (LEAK)
//
// Round-4 calibration picks DIFFERENT cells for the two tiers based
// on which row dominates real corpus writing:
//
//   TITLE_PREFIX (Mr., Dr., Prof., Ph., ...): suppress on UPPERCASE.
//     The dominant legitimate pattern is "Mr. Smith" / "Dr. Jones"
//     (row 4 in title form — the proper-noun continuation). The
//     row-4 uppercase-title-continuation leak is caught downstream
//     by the Order 4.5 verifier. The "...by Dr. it shows X"
//     lowercase-continuation leak is caught HERE at the syntactic
//     layer (row 3 splits and the uncited prefix rejects).
//
//   NEUTRAL (Inc., Corp., etc., No., Jan., U.S., ...): suppress on
//     LOWERCASE or DIGIT. The dominant legitimate pattern is
//     "Inc. is widely used" / "No. 1" / "Jan. 15" (row 1 + numeric
//     reference variants). The row-3 lowercase-neutral-continuation
//     leak is caught downstream by the Order 4.5 verifier. Row 2
//     uppercase-neutral ("U.S. Treasury") false-splits at this
//     layer — the verifier does not undo false-splits, so this
//     remains a known false-reject for proper-noun compound
//     continuations.
//
// The remaining row-3 (neutral lowercase) and row-4 (title uppercase)
// LEAKS are the cost of preserving legitimate sentence structures in
// the other two rows. Closing them at the splitter layer requires:
//   - Always-split (breaks rows 1 + 2 — every "Inc. is..." or
//     "U.S. Treasury..." legitimate sentence rejects), OR
//   - Semantic understanding (LLM-verification pass).
//
// Order 4.5 (KB LLM verification agent, shipped in this PR per Codex
// round-4 verdict) closes both residuals at the LLM layer. The
// verifier runs downstream of this validator, takes the candidate
// answer + the kept corpus IDs, and emits a per-claim verdict that
// detects clause-level uncited claims the splitter cannot catch.
// Spec §6 (verbatim verifier prompt) and Spec §7 (pipeline wiring)
// document the structural close. See src/lib/knowledge-base-verifier.ts
// for the implementation.
//
// This validator remains the primary syntactic gate — it catches the
// row-1/row-2 splitter bugs (the decimal "$1.50" case that motivated
// PR #67 in the first place) deterministically and cheaply, without
// burning a Claude call. The verifier is the secondary semantic gate
// that catches the row-3/row-4 run-on leaks the splitter cannot.
//
// Special notes:
//   - "St." (Saint / Street) moved title→neutral (round-3 nit #5).
//     Ambiguous in business writing; neutral default is safer.
//   - "Ph" in title set covers the rare "Ph. D." with internal
//     space; the no-space "Ph.D." form is already safe via the
//     no-whitespace look-ahead path (round-3 item 2).
//   - "may" deliberately NOT in neutral set — ambiguous with the
//     modal verb and almost always written in full.
// ============================================================================
const TITLE_PREFIX_ABBREVIATIONS: ReadonlySet<string> = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr",
  "hon", "rev", "gov", "sgt", "lt", "col", "pres",
  "ph",  // Ph.D. — added round-3 per Codex item 2 to cover the
         // (rare) "Ph. D." form with internal space; the no-space
         // "Ph.D." form was already safe via the no-whitespace
         // look-ahead path.
]);

const NEUTRAL_ABBREVIATIONS: ReadonlySet<string> = new Set([
  // Company suffixes.
  "inc", "corp", "ltd", "co", "llc", "plc",
  // Latin / connector.
  "etc", "vs", "cf", "ca", "ie", "eg", "viz",
  // Reference / numbered.
  "no", "vol", "ed", "ch", "pp", "fig",
  "art", "para", "sec",  // article, paragraph, section (round-3 item 3)
  // Time.
  "am", "pm",
  // Calendar month abbreviations (round-3 item 3). Skip "may" —
  // ambiguous with the modal verb and almost always written in
  // full anyway.
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept",
  "oct", "nov", "dec",
  // St. (Saint / Street) — round-3 nit #5. Moved from title to
  // neutral because business writing uses it both as title-like and
  // as standalone, and the conditional suppression is the right
  // default.
  "st",
]);

// Compound abbreviations whose form is letter-period-letter (e.g.
// "U.S.", "e.g.", "a.m."). The PRIOR period (inside the compound)
// is suppressed by the look-ahead rule — there's no whitespace
// between "." and the following letter, so the standard rule
// already declines to split. The TRAILING period of a compound
// is treated as a neutral abbreviation: suppress on lowercase
// continuation, allow boundary on uppercase.
const COMPOUND_ABBREVIATIONS: ReadonlyArray<RegExp> = [
  /\b[uU]\.[sS]$/,
  /\b[uU]\.[kK]$/,
  /\b[uU]\.[nN]$/,
  /\b[eE]\.[uU]$/,
  /\b[eE]\.[gG]$/,
  /\b[iI]\.[eE]$/,
  /\b[aA]\.[mM]$/,
  /\b[pP]\.[mM]$/,
  /\b[pP][hH]\.[dD]$/,  // Ph.D.
];

type AbbreviationKind = "title" | "neutral" | null;

function abbreviationKind(text: string, periodIdx: number): AbbreviationKind {
  const beforePeriod = text.slice(0, periodIdx);
  // Compound patterns get neutral treatment (suppress on lowercase
  // continuation, allow boundary on uppercase).
  for (const pat of COMPOUND_ABBREVIATIONS) {
    if (pat.test(beforePeriod)) return "neutral";
  }
  // Single-word lookups.
  const m = beforePeriod.match(/([A-Za-z]+)$/);
  if (!m) return null;
  const word = m[1].toLowerCase();
  if (TITLE_PREFIX_ABBREVIATIONS.has(word)) return "title";
  if (NEUTRAL_ABBREVIATIONS.has(word)) return "neutral";
  return null;
}

/**
 * Sentence-boundary detection. A terminator (. ! ?) is a sentence
 * boundary ONLY when at least one of:
 *
 *   - It sits at end-of-string / end-of-line.
 *   - It is followed by whitespace + the likely first character of
 *     the next sentence: uppercase letter, opening bracket `[`
 *     (for a citation tag at the start of the next sentence — rare
 *     but possible), opening paren `(`, or quote mark.
 *
 * AND the terminator is NOT one of:
 *
 *   - The period inside a decimal number (digit-period-digit).
 *     Cowork round-3 smoke surfaced this as the root cause of
 *     deterministic Activation-query failures: the model emitted
 *     "$1.50 to $3.00 [...]" correctly cited, but the splitter
 *     cut at the first period and rejected the answer.
 *   - The closing period of a common abbreviation (Mr., Dr., Inc.,
 *     Corp., etc., U.S., e.g., i.e., a.m., p.m., ...).
 *
 * Worked examples (each one is a single test case in the comment
 * here — if a future change breaks one, the smoke test will catch
 * it but we want the documented behavior to live alongside the code):
 *
 *   "$1.50 to $3.00 [corpus_id:x]."     -> 1 sentence
 *   "AOR stands for it [corpus_id:a]. It is widely used [corpus_id:a]."  -> 2 sentences
 *   "Mr. Smith works at Inc. Corp."     -> 1 sentence
 *   "Per e.g. and i.e. usage [corpus_id:a]."   -> 1 sentence
 *   "U.S. dollars [corpus_id:a]."       -> 1 sentence
 *   "Why? Because [corpus_id:a]."       -> 2 sentences (? + space + uppercase)
 *   "The fee is $5. Five dollars [corpus_id:a]."  -> 2 sentences (period + space + uppercase, NOT a decimal)
 */
function chunkIntoFactualSentences(markdown: string): string[] {
  const chunks: string[] = [];
  // Strip code fences first — content inside fenced blocks isn't a
  // synthesis claim that needs grounding. Replace with "\n\n" rather
  // than "" (round-3 item 4) so an inline fence between two clauses
  // doesn't concatenate them into a single artificial line.
  const stripped = markdown.replace(/```[\s\S]*?```/g, "\n\n");
  for (const line of stripped.split("\n")) {
    const lineText = line.trim();
    if (lineText.length === 0) continue;
    // Markdown header / horizontal rule — no factual content of its own.
    if (/^#{1,6}\s/.test(lineText) || /^[-_*]{3,}$/.test(lineText)) continue;
    // Strip leading list-bullet / numbered-list markers, but DO keep
    // the rest of the line — the substantive content lives there.
    const text = lineText.replace(/^(\s*[-*+]\s+|\s*\d+\.\s+|\s*>\s+)/, "");
    if (text.length === 0) continue;

    // Imperative sentence-scan with decimal + abbreviation guards.
    let prev = 0;
    let i = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch !== "." && ch !== "!" && ch !== "?") {
        i++;
        continue;
      }

      // Consume any additional terminators ("...", "?!").
      let j = i + 1;
      while (j < text.length && /[.!?]/.test(text[j])) j++;

      // Look-behind guard: period inside a decimal number?
      // Pattern is digit-period-digit. Only triggers on a single
      // period, not "..." (which has no digit context).
      if (ch === "." && j - i === 1 && i > 0 && /\d/.test(text[i - 1])) {
        const afterChar = i + 1 < text.length ? text[i + 1] : "";
        if (/\d/.test(afterChar)) {
          // Decimal. NOT a boundary.
          i = i + 1;
          continue;
        }
      }

      // Look-behind guard: closing period of a common abbreviation?
      // Round-4 conditional suppression in both tiers (per Codex
      // round-3 blocker + items 2/3/5):
      //   - "title" prefix (Mr., Dr., Prof., Ph., St. moved out):
      //     suppress only on uppercase letter continuation (proper
      //     noun pattern). Fall through on lowercase / digit / other
      //     so "...by Dr. it shows X" splits and the uncited "...by
      //     Dr" chunk is caught by the validator.
      //   - "neutral" (Inc., Corp., etc., U.S., e.g., Jan., No., St.):
      //     suppress on lowercase letter OR digit continuation —
      //     this catches the common business-writing forms
      //     "Inc. is widely used", "No. 1", "Jan. 15", "Sept. 3".
      //     Fall through on uppercase so "Inc. It also..." splits.
      if (ch === "." && j - i === 1) {
        const kind = abbreviationKind(text, i);
        if (kind === "title" || kind === "neutral") {
          let look = j;
          while (look < text.length && /\s/.test(text[look])) look++;
          const nextChar = look < text.length ? text[look] : "";
          if (kind === "title") {
            // Suppress only when next char is an uppercase letter
            // (proper noun continuation, the dominant pattern).
            if (/[A-Z]/.test(nextChar)) {
              i = j;
              continue;
            }
          } else {
            // Neutral: suppress on lowercase letter OR digit
            // (continuation prose OR numbered reference like
            // "No. 1", "Jan. 15", "Sept. 3").
            if (/[a-z0-9]/.test(nextChar)) {
              i = j;
              continue;
            }
          }
          // Otherwise fall through to the standard look-ahead.
        }
      }

      // Look-ahead: end-of-line, or whitespace + any character?
      // Codex round-3 blocker #1: the prior look-ahead required the
      // next char to be uppercase / `[` / `(` / quote, which merged
      // lowercase- and digit-start sentences ("ok. yes it does") into
      // the prior chunk and hid their (often uncited) claims behind
      // one trailing citation. The broadened rule treats any
      // post-whitespace character as a boundary trigger; the
      // abbreviation guards above already cover the legitimate
      // suppression cases.
      let isBoundary = false;
      if (j >= text.length) {
        isBoundary = true;
      } else {
        let k = j;
        let sawWhitespace = false;
        while (k < text.length && /\s/.test(text[k])) {
          sawWhitespace = true;
          k++;
        }
        if (sawWhitespace && k < text.length) {
          isBoundary = true;
        }
      }

      if (isBoundary) {
        const sentenceText = text.slice(prev, j).trim();
        if (sentenceText.length > 0) {
          chunks.push(sentenceText);
        }
        // Advance past the terminator and any following whitespace.
        prev = j;
        while (prev < text.length && /\s/.test(text[prev])) prev++;
        i = prev;
      } else {
        i = j;
      }
    }

    // Final partial sentence at end-of-line.
    if (prev < text.length) {
      const sentenceText = text.slice(prev).trim();
      if (sentenceText.length > 0) {
        chunks.push(sentenceText);
      }
    }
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

// Round 3 (REVERTED in round 4 post-Codex review). I previously
// introduced a per-paragraph + specifics-only validator on the
// argument that natural-language conventions don't cite topic
// sentences. Codex correctly flagged two blockers:
//   (1) Non-numeric substantive claims can ship uncited if any
//       sibling sentence in the paragraph has a citation —
//       "AOR means Agency of Record. It is used in sponsorship
//       planning [corpus_id:x]." passes the relaxed rule but the
//       first sentence is a factual claim.
//   (2) The spec §3 locked prompt says "every factual claim must
//       be IMMEDIATELY followed by a citation tag." Per-paragraph
//       grounding violates the "immediately followed" wording at
//       the spec text level, regardless of how reasonable the
//       relaxation argument is.
// The right long-term fix is an LLM-verification pass parallel to
// the Strategy Oversight Agent — an LLM can semantically
// distinguish topic restatement from factual claim. That's a
// v0.2 deferral. For now we honor the locked §3 spec verbatim:
// strict per-sentence rule. Temperature 0.2 + named-failure-mode
// retry guidance are the practical mitigations.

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

  // Codex Order 4 #1 round 2 — REINSTATED in round 4 after Codex
  // round-3 blocker review caught the per-paragraph relaxation
  // violating §3's "immediately followed" wording. Every sentence
  // that carries claim content (any letter content after stripping
  // citation tags, not a list lead-in ending in ':') must carry
  // at least one citation tag inline.
  const sentences = chunkIntoFactualSentences(trimmed);
  for (const s of sentences) {
    // Skip pure-scaffolding (citation-tag-only, punctuation-only).
    if (!sentenceHasLetters(s)) continue;
    // Skip lead-ins; the items they introduce are validated separately.
    if (isListLeadIn(s)) continue;
    if (!sentenceHasCitation(s)) {
      // Truncate the sentence in the reason so audit_log args stay
      // sensible; the validation_reason is what the route stamps.
      const snippet = s.slice(0, 120) + (s.length > 120 ? "…" : "");
      return {
        ok: false,
        reason: `uncited factual sentence: ${snippet}`,
      };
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

// Per-pass verifier tele (zero when verifier didn't run).
interface VerifierTele {
  tokens_in: number;
  tokens_out: number;
  cache_read_tokens: number;
  cache_create_tokens: number;
}
const ZERO_VERIFIER_TELE: VerifierTele = {
  tokens_in: 0,
  tokens_out: 0,
  cache_read_tokens: 0,
  cache_create_tokens: 0,
};

// FAIL-CLOSED VERIFIER POSTURE (Codex round-5 blockers 2 + 3).
//
// Earlier rounds treated verifier infrastructure failures (timeout,
// parse_error, provider error) as soft-degrade — ship the answer
// based on the strict validator alone. That re-opened the exact
// row-3 / row-4 splitter leaks the verifier exists to close. The
// verifier IS the structural close per Codex round-4 verdict; if
// it cannot run, the spec's "no uncited answer ships" property
// must be preserved by falling back, not by trusting the splitter.
//
// New rule: any non-ok verifier outcome on a pass is treated as a
// pass failure. On first pass it triggers the retry path. On the
// retry pass it triggers the fallback string.
//
//   Verifier statuses and what they mean for the pass:
//     "ok"             -> pass succeeds, answer eligible to ship
//     "uncited_claim"  -> verifier rejected; specific claims known
//     "timeout"        -> verifier infra failure; treat as rejection
//     "parse_error"    -> verifier infra failure; treat as rejection
//     "error"          -> verifier infra failure; treat as rejection
//     "not_run"        -> verifier never invoked (synth failed first
//                         or empty corpus); the synth-side status
//                         drives the outcome
//
// This means in a sustained verifier outage, every KB query falls
// back to the "knowledge base does not have this information"
// state. That is the right behavior under the locked §3 spec:
// fallback beats shipping a potentially-uncited answer.

export async function synthesizeKnowledgeBaseAnswer(
  query: string,
  kept: KbCuratorKeptItem[]
): Promise<KbRunResult> {
  const t0 = Date.now();
  const empty: Omit<KbRunResult, "status" | "verifier_status"> = {
    answer_markdown: null,
    citations: [],
    validation_reason: null,
    duration_ms: 0,
    tokens_in: 0,
    tokens_out: 0,
    cache_read_tokens: 0,
    cache_create_tokens: 0,
    cited_corpus_ids: [],
    first_verifier_status: "not_run",
  };

  // Fail-soft per Spec §5: if retrieval returns zero kept items,
  // the synthesis pass does not run; the verifier doesn't run either.
  if (kept.length === 0) {
    return {
      ...empty,
      status: "empty_corpus",
      verifier_status: "not_run",
      duration_ms: Date.now() - t0,
    };
  }

  const keptIds = new Set(kept.map((k) => k.corpus_id));
  const userText = buildUserPrompt(query, kept);

  // ---- First synthesis pass + verifier ----
  const first = await runSynthesisRoundTrip(userText, keptIds, null);
  let verifierFirstStatus: KbVerifierStatus = "not_run";
  let verifierFirstTele: VerifierTele = ZERO_VERIFIER_TELE;
  let firstUncitedClaims: string[] = [];

  if (first.status === "ok" && first.answerMarkdown) {
    const v = await verifyKnowledgeBaseAnswer(first.answerMarkdown, kept);
    verifierFirstStatus = v.status;
    verifierFirstTele = {
      tokens_in: v.tokens_in,
      tokens_out: v.tokens_out,
      cache_read_tokens: v.cache_read_tokens,
      cache_create_tokens: v.cache_create_tokens,
    };
    firstUncitedClaims = v.uncited_claims;
  }

  const firstTele = {
    tokens_in: first.tokensIn + verifierFirstTele.tokens_in,
    tokens_out: first.tokensOut + verifierFirstTele.tokens_out,
    cache_read_tokens: first.cacheRead + verifierFirstTele.cache_read_tokens,
    cache_create_tokens: first.cacheCreate + verifierFirstTele.cache_create_tokens,
  };

  // First-pass success: synthesis ok AND verifier ok. Strict.
  if (first.status === "ok" && verifierFirstStatus === "ok") {
    return {
      answer_markdown: first.answerMarkdown,
      citations: [] as KnowledgeBaseCitation[],
      validation_reason: null,
      cited_corpus_ids: first.citedIds,
      ...firstTele,
      status: "ok",
      verifier_status: verifierFirstStatus,
      first_verifier_status: verifierFirstStatus,
      duration_ms: Date.now() - t0,
    };
  }

  // Determine whether a retry is justified. Three retryable conditions:
  //   (a) synthesis returned validation_error from the strict validator
  //   (b) synthesis ok but verifier flagged uncited_claim
  //   (c) synthesis ok but verifier had an infrastructure failure
  //       (timeout, parse_error, error) — fail-closed retry per
  //       Codex round-5 blockers 2 + 3.
  // Synthesis infrastructure failures (timeout, parse_error, error)
  // are NON-retryable — retrying immediately would burn tokens against
  // a likely-still-broken pipe. Same posture as pre-round-5.
  type RetryTrigger =
    | { source: "validator"; reason: string }
    | { source: "verifier_uncited"; reason: string }
    | { source: "verifier_infra"; reason: string };

  let retryTrigger: RetryTrigger | null = null;
  if (first.status === "validation_error") {
    retryTrigger = {
      source: "validator",
      reason: first.validationReason ?? "validator rejected output",
    };
  } else if (first.status === "ok" && verifierFirstStatus === "uncited_claim") {
    retryTrigger = {
      source: "verifier_uncited",
      reason: `verifier flagged uncited claims: ${firstUncitedClaims
        .map((c) => `"${c}"`)
        .join("; ")}`,
    };
  } else if (
    first.status === "ok" &&
    (verifierFirstStatus === "timeout" ||
      verifierFirstStatus === "parse_error" ||
      verifierFirstStatus === "error")
  ) {
    retryTrigger = {
      source: "verifier_infra",
      reason: `verifier did not complete (status=${verifierFirstStatus}); fail-closed retry`,
    };
  }

  if (!retryTrigger) {
    // synth_first infra error (timeout / parse_error / error). Fallback.
    console.warn(
      `[knowledge_base] non-retryable status=${first.status} on first pass; returning fallback`
    );
    return {
      ...empty,
      ...firstTele,
      status: first.status,
      validation_reason: first.validationReason,
      verifier_status: verifierFirstStatus,
      first_verifier_status: verifierFirstStatus,
      duration_ms: Date.now() - t0,
    };
  }

  console.warn(
    `[knowledge_base] first pass failed (${retryTrigger.source}: ${retryTrigger.reason}); retrying once`
  );

  // Retry guidance — names which gate flagged the failure (or that
  // the verifier could not complete) and reproduces the canonical
  // §6 clause-level citation rule. Cached SYSTEM_PROMPT + verbatim
  // §3 + base task-scoping remain identical above this block so
  // prompt caching still hits on retry.
  const retryHeader =
    retryTrigger.source === "verifier_infra"
      ? `RETRY CONTEXT — the citation discipline verifier could not complete on your previous answer (${retryTrigger.reason}). Re-output the answer with maximum citation discipline as a precaution; the verifier will run again on the new output and must succeed.`
      : `RETRY CONTEXT — your previous answer was rejected by the citation discipline ${
          retryTrigger.source === "verifier_uncited"
            ? "verifier (second-pass LLM check)"
            : "validator (per-sentence syntactic check)"
        }.
Failure reason: ${retryTrigger.reason}`;

  const retryGuidance = `${retryHeader}

The strict rule: every factual claim — every sentence, and every independent factual clause within a sentence — must be immediately followed by at least one [corpus_id:<id>] tag from the kept set. There are no exceptions for definitional openers, topic restatements, summary sentences, or short transitions. The only sentence shape that may go uncited is a list / quote lead-in ending in ":" (the bullet items the lead-in introduces carry their own citations).

Common failure shapes:
  - Definitional opener uncited: "<TERM> stands for <DEFINITION>." — this is a factual claim about a vocabulary term and MUST carry a citation.
  - Run-on hiding an earlier claim: "<CLAIM A>. <abbrev with period>. <CLAIM B [corpus_id:x]>." — an abbreviation period (Dr., Inc., etc., U.S., e.g.) can merge two distinct claims; the trailing citation does NOT cover the earlier claim. Each clause needs its own inline citation.
  - Comma-joined claims: "<CLAIM A>, <CLAIM B [corpus_id:x]>" — same issue. Each independent factual clause needs its own inline citation, before the next clause begins.

Re-output the answer now. This time:
- Every sentence AND every independent factual clause within a sentence must end with at least one [corpus_id:<id>] tag from the kept set above.
- Use only IDs that appear in the kept set above. Do not invent IDs.
- If a sentence is hard to ground in one corpus item, cite multiple with adjacent tags.
- If a sentence or clause is genuinely unsupported by the kept set, drop it entirely rather than ship it uncited.
- Do not introduce numeric specifics (dollar amounts, percentages, year ranges, dates) that are not present in the kept set bodies — invent nothing.
- If the corpus genuinely does not answer the question, output exactly the fallback string from your earlier instructions.

Output the answer now.`;

  // ---- Retry: second synthesis pass + verifier ----
  const second = await runSynthesisRoundTrip(userText, keptIds, retryGuidance);
  let verifierSecondStatus: KbVerifierStatus = "not_run";
  let verifierSecondTele: VerifierTele = ZERO_VERIFIER_TELE;
  let secondUncitedClaims: string[] = [];

  if (second.status === "ok" && second.answerMarkdown) {
    const v2 = await verifyKnowledgeBaseAnswer(second.answerMarkdown, kept);
    verifierSecondStatus = v2.status;
    verifierSecondTele = {
      tokens_in: v2.tokens_in,
      tokens_out: v2.tokens_out,
      cache_read_tokens: v2.cache_read_tokens,
      cache_create_tokens: v2.cache_create_tokens,
    };
    secondUncitedClaims = v2.uncited_claims;
  }

  const aggregatedTele = {
    tokens_in:
      first.tokensIn +
      verifierFirstTele.tokens_in +
      second.tokensIn +
      verifierSecondTele.tokens_in,
    tokens_out:
      first.tokensOut +
      verifierFirstTele.tokens_out +
      second.tokensOut +
      verifierSecondTele.tokens_out,
    cache_read_tokens:
      first.cacheRead +
      verifierFirstTele.cache_read_tokens +
      second.cacheRead +
      verifierSecondTele.cache_read_tokens,
    cache_create_tokens:
      first.cacheCreate +
      verifierFirstTele.cache_create_tokens +
      second.cacheCreate +
      verifierSecondTele.cache_create_tokens,
  };

  // Retry success: synthesis ok AND verifier ok. Strict — no
  // soft-degrade on the retry path either.
  if (second.status === "ok" && verifierSecondStatus === "ok") {
    console.log(
      `[knowledge_base] retry succeeded — synthesis + verifier both passed (first_verifier=${verifierFirstStatus})`
    );
    return {
      answer_markdown: second.answerMarkdown,
      citations: [] as KnowledgeBaseCitation[],
      validation_reason: null,
      cited_corpus_ids: second.citedIds,
      ...aggregatedTele,
      status: "ok",
      verifier_status: verifierSecondStatus,
      first_verifier_status: verifierFirstStatus,
      duration_ms: Date.now() - t0,
    };
  }

  // Retry failed at some gate. Compose the most actionable reason
  // and the appropriate final status for the audit row.
  let finalStatus: KnowledgeBaseAgentStatus;
  let finalReason: string | null;
  if (second.status !== "ok") {
    // Synthesis itself failed on retry. Surface its status.
    finalStatus = second.status;
    finalReason = second.validationReason;
  } else if (verifierSecondStatus === "uncited_claim") {
    finalStatus = "validation_error";
    finalReason = `verifier flagged uncited claims on retry: ${secondUncitedClaims
      .map((c) => `"${c}"`)
      .join("; ")}`;
  } else {
    // Verifier infrastructure failure on retry. Map to validation_error
    // so the route's existing failure-state handling kicks in — the
    // user sees the fallback string. The audit row captures the
    // specific verifier_status for forensic queries.
    finalStatus = "validation_error";
    finalReason = `verifier did not complete on retry (status=${verifierSecondStatus}); fail-closed fallback`;
  }

  console.warn(
    `[knowledge_base] retry also failed: status=${finalStatus} ` +
      `verifier=${verifierSecondStatus} first_verifier=${verifierFirstStatus} reason=${finalReason}`
  );
  return {
    ...empty,
    ...aggregatedTele,
    status: finalStatus,
    validation_reason: finalReason,
    verifier_status: verifierSecondStatus,
    first_verifier_status: verifierFirstStatus,
    duration_ms: Date.now() - t0,
  };
}

