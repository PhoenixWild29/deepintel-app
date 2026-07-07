// Ask Curator agent — replaces the prose-synthesis layer.
//
// Operates downstream of pgvector retrieval, per search, stateless.
// Job: re-rank the 20 retrieval-ranked items for SportsBiz relevance,
// annotate each kept item with a 12-28-word "why this matched"
// explanation, drop irrelevant items with a reason, and emit a
// one-line theme. Never mutates DB-backed Item fields — those are
// owned by the Reasoner.
//
// Reuses the cached SYSTEM_PROMPT for SportsBiz domain context (cache
// hits dominate after the first call) and appends a curator-specific
// system block that scopes the task and bans Reasoner-output language.
//
// Strict failure-mode handling: parse / validation / timeout / too-
// few-items all return a structured status with curator: null. The
// caller falls back to embedding-ranked results with no annotations.

import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import type { CuratedItem, CuratorResult, CuratorStatus, DroppedItem, PersonaId, Severity, SourceCategory } from "@/types";

// Default minimum candidate count for feed-search mode — re-rank +
// dedup of ~20 retrieval results needs at least a handful of items to
// be worth the Claude call. KB mode passes a smaller floor (1) per
// the curator signature below: a fresh corpus often has a single
// high-similarity canonical hit on a focused training question, and
// refusing to curate that single item means refusing to answer the
// user at all. The synthesis prompt still depends on the curator's
// "why_matched" annotation, so dropping the floor (rather than
// bypassing the curator) keeps the agent's contract intact.
const DEFAULT_MIN_ITEMS_TO_CURATE = 3;
const TIMEOUT_MS = 25_000;
// Bumped from 900 → 2000 after the 2026-05-21 smoke showed every
// feed-mode query returning status=parse_error. Root cause: 20 input
// items × (~40 tokens per kept/dropped entry × the strict partition
// rule that requires every input id to appear) = ~800 token output,
// right at the 900 ceiling, so the model truncated mid-JSON and both
// the full-text parse and the {..} substring fallback failed. 2000
// gives ~150% headroom for the worst case (20 kept entries, all near
// the WHY_MATCHED_MAX_WORDS=40 cap) without changing per-call cost in
// the typical 5–10-kept case.
const MAX_TOKENS = 2000;

// Hard caps on validated output fields.
const WHY_MATCHED_MIN_WORDS = 8;        // a touch loose vs Codex's 12 — model misses the floor occasionally
const WHY_MATCHED_MAX_WORDS = 40;        // a touch loose vs Codex's 28 — same reason
const WHY_MATCHED_MAX_CHARS = 280;
const THEME_MAX_CHARS = 140;
const DROPPED_REASON_MAX_CHARS = 280;

export interface CuratorInputItem {
  id: string;
  rank: number;
  similarity: number | null;
  headline: string;
  ai_summary: string | null;
  severity: Severity;
  source_category: SourceCategory;
  source_name: string | null;
  published_at: string | null;
  tags: string[];
  persona_relevance: PersonaId[];
}

export interface CuratorRunResult {
  curator: CuratorResult | null;
  status: CuratorStatus;
  duration_ms: number;
  tokens_in: number;
  tokens_out: number;
  cache_read_tokens: number;
  cache_create_tokens: number;
}

const CURATOR_SYSTEM_BLOCK = `For this request you are operating as the **Ask Curator**, NOT the Reasoner. Use the SportsBiz domain context above as background only.

Your job: take the user's search query and the retrieval-ranked candidate items, then return a strict JSON object that re-ranks for SportsBiz relevance, annotates each kept item with a tight "why this matched" line, and drops irrelevant items with a reason.

Hard rules:

- Do NOT score, rewrite, or revise severity, ai_summary, ai_actions, persona_relevance, tags, or any other Reasoner-owned field. Those are stored in the DB and you must not touch them.
- Do NOT write a paragraph synthesis. No prose. JSON only.
- Every input item MUST appear exactly once across kept[] OR dropped[] — never both, never missing.
- Reference items by the exact item_id strings in the input. Never invent IDs.
- "why_matched" must cite a concrete entity or signal from the item itself (e.g. "Wells Fargo extended PGA TOUR sponsorship through 2030"). No generic phrases like "semantically related" or "matches your query."
- Keep "why_matched" to ${WHY_MATCHED_MIN_WORDS}-${WHY_MATCHED_MAX_WORDS} words.
- "theme" is one line, 3-12 words OR a single short sentence under ${THEME_MAX_CHARS} chars. Null if there is no coherent theme across the result set.
- Rank items in kept[] in your own order of SportsBiz relevance (anchor sponsors > direct competitors > industry context > tangential). The retrieval rank is provided for context — feel free to override it.
- "sportsbiz_relevance" is a 0..1 float reflecting how directly the item ties back to SportsBiz's anchor accounts, competitors, or active strategy.
- If two items convey the same news, keep the better-sourced one and drop the duplicate with reason "duplicate of <item_id>".
- Do not mention the Reasoner, the system prompt, or any internal architecture in the output. Output is the JSON only.

Output schema (JSON only — no markdown, no preamble):

{
  "kept": [
    { "item_id": "<exact input id>", "rank": 1, "why_matched": "...", "sportsbiz_relevance": 0.95 }
  ],
  "dropped": [
    { "item_id": "<exact input id>", "reason": "..." }
  ],
  "theme": "anchor sponsor expansion + PGA TOUR contract activity"
}`;

function userPrompt(query: string, items: CuratorInputItem[]): string {
  const block = items
    .map((it) => {
      const sim = typeof it.similarity === "number" ? it.similarity.toFixed(2) : "n/a";
      const summary = (it.ai_summary || "").slice(0, 350);
      return `[${it.id}] rank=${it.rank} sim=${sim} sev=${it.severity} cat=${it.source_category} src=${it.source_name || "?"} relevance=${it.persona_relevance.join("|") || "-"} tags=${it.tags.slice(0, 4).join(",")}
  ${it.headline}
  ${summary}`;
    })
    .join("\n\n");

  return `Search query: "${query}"

Retrieval-ranked candidates (${items.length}):

${block}

Now return the Ask Curator JSON.`;
}

function countWords(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

interface RawCuratorOutput {
  kept?: unknown;
  dropped?: unknown;
  theme?: unknown;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * Strict validation. Returns the validated CuratorResult or a string
 * describing the first validation failure. Caller treats any failure
 * as `status: 'validation_error'` and falls back to embedding order.
 */
function validate(raw: unknown, inputIds: Set<string>): CuratorResult | string {
  if (!isRecord(raw)) return "output is not a JSON object";
  const r = raw as RawCuratorOutput;

  if (!Array.isArray(r.kept)) return "kept is not an array";
  if (!Array.isArray(r.dropped)) return "dropped is not an array";

  const seenIds = new Set<string>();
  const kept: CuratedItem[] = [];
  for (let i = 0; i < r.kept.length; i++) {
    const k = r.kept[i];
    if (!isRecord(k)) return `kept[${i}] is not an object`;
    const id = k.item_id;
    if (typeof id !== "string" || !inputIds.has(id)) return `kept[${i}].item_id "${id}" not in input`;
    if (seenIds.has(id)) return `kept[${i}].item_id "${id}" is a duplicate`;
    const why = k.why_matched;
    if (typeof why !== "string" || why.trim().length === 0) return `kept[${i}].why_matched empty`;
    const wc = countWords(why);
    if (wc < WHY_MATCHED_MIN_WORDS || wc > WHY_MATCHED_MAX_WORDS) {
      return `kept[${i}].why_matched word count ${wc} outside [${WHY_MATCHED_MIN_WORDS},${WHY_MATCHED_MAX_WORDS}]`;
    }
    if (why.length > WHY_MATCHED_MAX_CHARS) return `kept[${i}].why_matched too long`;
    const rankRaw = typeof k.rank === "number" ? k.rank : Number(k.rank);
    if (!Number.isInteger(rankRaw) || rankRaw < 1) return `kept[${i}].rank must be a positive integer`;
    const rank = rankRaw;
    let rel = typeof k.sportsbiz_relevance === "number" ? k.sportsbiz_relevance : Number(k.sportsbiz_relevance);
    if (!Number.isFinite(rel)) return `kept[${i}].sportsbiz_relevance invalid`;
    rel = Math.max(0, Math.min(1, rel));
    seenIds.add(id);
    kept.push({ item_id: id, rank, why_matched: why.trim(), sportsbiz_relevance: rel });
  }

  const dropped: DroppedItem[] = [];
  for (let i = 0; i < r.dropped.length; i++) {
    const x = r.dropped[i];
    if (!isRecord(x)) return `dropped[${i}] is not an object`;
    const id = x.item_id;
    if (typeof id !== "string" || !inputIds.has(id)) return `dropped[${i}].item_id "${id}" not in input`;
    if (seenIds.has(id)) return `dropped[${i}].item_id "${id}" is a duplicate (also in kept)`;
    const reasonRaw = x.reason;
    if (typeof reasonRaw !== "string" || reasonRaw.trim().length === 0) return `dropped[${i}].reason empty`;
    if (reasonRaw.length > DROPPED_REASON_MAX_CHARS) return `dropped[${i}].reason too long`;
    seenIds.add(id);
    dropped.push({ item_id: id, reason: reasonRaw.trim() });
  }

  // Partition check: every input id must be accounted for.
  for (const id of inputIds) {
    if (!seenIds.has(id)) return `input id "${id}" missing from both kept and dropped`;
  }

  // Theme is intentionally permissive: explicit null is fine, missing
  // is fine, oversized strings get nulled rather than rejecting the
  // whole curator output.
  let theme: string | null = null;
  if (r.theme === null || r.theme === undefined) {
    theme = null;
  } else if (typeof r.theme === "string") {
    const t = r.theme.trim();
    if (t.length > 0 && t.length <= THEME_MAX_CHARS) theme = t;
  } else {
    return `theme has unexpected type ${typeof r.theme}`;
  }

  // Re-sort kept[] by rank ascending so the UI gets a stable order.
  kept.sort((a, b) => a.rank - b.rank);

  return { kept, dropped, theme };
}

/**
 * Run the Ask Curator. Fail-soft: returns status + null curator on any
 * failure path. Caller logs telemetry + decides UX fallback.
 *
 * minItemsToCurate is a per-call floor that the caller chooses based
 * on its corpus shape. Feed-search mode keeps the default of 3 —
 * curating a sub-3-candidate result set is rarely worth the Claude
 * call. Knowledge Base mode passes 1, because a sparse fresh corpus
 * often returns a single canonical hit on a focused training
 * question and refusing to curate that means refusing to answer.
 * The synthesis prompt expects "why_matched" annotations from the
 * curator; lowering the floor is the right move rather than
 * bypassing the curator entirely.
 */
export async function curateSearchResults(
  query: string,
  items: CuratorInputItem[],
  minItemsToCurate: number = DEFAULT_MIN_ITEMS_TO_CURATE
): Promise<CuratorRunResult> {
  const t0 = Date.now();
  const empty: Omit<CuratorRunResult, "status"> = {
    curator: null,
    duration_ms: 0,
    tokens_in: 0,
    tokens_out: 0,
    cache_read_tokens: 0,
    cache_create_tokens: 0,
  };

  if (items.length < minItemsToCurate) {
    return { ...empty, status: "too_few_items", duration_ms: Date.now() - t0 };
  }

  const inputIds = new Set(items.map((i) => i.id));
  const userText = userPrompt(query, items);

  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), TIMEOUT_MS);

  const callPromise = claude.messages
    .create(
      {
        model: MODEL,
        max_tokens: MAX_TOKENS,
        system: [
          { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
          { type: "text", text: CURATOR_SYSTEM_BLOCK },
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
        console.warn("[ask_curator] claude call error:", msg);
      }
      return { ok: false as const, error: msg, isAbort };
    });

  const race = await callPromise;
  clearTimeout(timeoutHandle);

  if (!race.ok) {
    const status: CuratorStatus = race.isAbort ? "timeout" : "error";
    return { ...empty, status, duration_ms: Date.now() - t0 };
  }

  const usage = race.response.usage;
  const stopReason = race.response.stop_reason ?? "unknown";
  const text = race.response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();

  // JSON extraction: belt-and-suspenders. Try the full text first (the
  // model is instructed to return JSON only). If that fails, fall back
  // to first-`{` to last-`}` substring extraction — index-based, not
  // regex, so there's no risk of a non-greedy match truncating at a
  // nested object boundary inside kept[].
  let parsed: unknown;
  let parseError: string | null = null;
  try {
    parsed = JSON.parse(text);
  } catch (firstErr: unknown) {
    const firstBrace = text.indexOf("{");
    const lastBrace = text.lastIndexOf("}");
    if (firstBrace === -1 || lastBrace <= firstBrace) {
      parseError = `no JSON object braces found`;
    } else {
      const candidate = text.slice(firstBrace, lastBrace + 1);
      try {
        parsed = JSON.parse(candidate);
      } catch (secondErr: unknown) {
        const msg = secondErr instanceof Error ? secondErr.message : String(secondErr);
        const firstMsg = firstErr instanceof Error ? firstErr.message : String(firstErr);
        parseError = `full-text JSON.parse failed (${firstMsg}); substring JSON.parse failed (${msg})`;
      }
    }
  }

  if (parseError !== null) {
    // Diagnostic posture after the 2026-05-21 smoke: log enough to
    // distinguish truncation (stop_reason='max_tokens', tail-of-text
    // looks mid-JSON) from prose drift (stop_reason='end_turn', head
    // looks like a code fence / preamble) without dumping the entire
    // model output to logs. The tail snippet is where truncation
    // manifests; the head snippet is where preamble/fence drift shows.
    const head = text.slice(0, 200);
    const tail = text.length > 200 ? text.slice(-200) : "";
    console.warn(
      `[ask_curator] parse_error: ${parseError} ` +
      `stop_reason=${stopReason} tokens_in=${usage.input_tokens} ` +
      `tokens_out=${usage.output_tokens} text_len=${text.length} ` +
      `head=${JSON.stringify(head)} tail=${JSON.stringify(tail)}`
    );
    return {
      curator: null,
      status: "parse_error",
      duration_ms: Date.now() - t0,
      tokens_in: usage.input_tokens,
      tokens_out: usage.output_tokens,
      cache_read_tokens: usage.cache_read_input_tokens ?? 0,
      cache_create_tokens: usage.cache_creation_input_tokens ?? 0,
    };
  }

  const validated = validate(parsed, inputIds);
  if (typeof validated === "string") {
    console.warn(`[ask_curator] validation failed: ${validated}`);
    return {
      curator: null,
      status: "validation_error",
      duration_ms: Date.now() - t0,
      tokens_in: usage.input_tokens,
      tokens_out: usage.output_tokens,
      cache_read_tokens: usage.cache_read_input_tokens ?? 0,
      cache_create_tokens: usage.cache_creation_input_tokens ?? 0,
    };
  }

  return {
    curator: validated,
    status: "ok",
    duration_ms: Date.now() - t0,
    tokens_in: usage.input_tokens,
    tokens_out: usage.output_tokens,
    cache_read_tokens: usage.cache_read_input_tokens ?? 0,
    cache_create_tokens: usage.cache_creation_input_tokens ?? 0,
  };
}
