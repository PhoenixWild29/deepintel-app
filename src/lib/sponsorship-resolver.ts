// Sponsorship entity resolver — Order 5 BP-2.
//
// Runs after the reasoner.ts ingest pass over newly-inserted items. For
// each item whose source_category implies a sponsorship event, it tries
// to identify which Brand and which Property the item is about, then:
//   - If both match an existing canonical row with high confidence AND
//     the item is in source_category='deals' (which is inherently
//     sponsorship-shaped per the Reasoner taxonomy), AUTO-LINK the item
//     to a sponsorship row, creating a 'rumored' status sponsorship if
//     no existing row for that Brand × Property pair was found.
//   - Otherwise, invoke the locked §2.5 LLM resolver to disambiguate
//     among the top heuristic candidates. The LLM also decides whether
//     the item is a sponsorship event at all. High-confidence LLM
//     matches auto-link the same way; low-confidence matches and non-
//     sponsorship-event verdicts land in resolver_review_queue for
//     admin curation.
//
// Architecture posture is parallel to the Order 2 Strategy Oversight
// Agent and Order 4.5 KB Verifier:
//   - Locked verbatim §2.5 system prompt from
//     Spec_Order_5_Brand_Property_Entity_Layer.md.
//   - Three-block prompt stack: cached SYSTEM_PROMPT + verbatim §2.5 +
//     additive task-scoping. The cached prefix shares with the curator,
//     synthesis agent, and KB verifier so calls bill at cache-read
//     pricing after the first call of a deployment.
//   - Temperature 0 — resolver is classifying entity matches, not
//     generating prose.
//   - AbortController-backed 20s timeout. Fail-soft on every
//     infrastructure path so the upstream reasoner.ts cron continues
//     even when the resolver degrades. Spec §2.4: "if the LLM call
//     fails, the item still lands in items normally; the entity link
//     is just missing and can be added later."
//
// Heuristic matching is word-boundary case-insensitive against
// brands.canonical_name + brands.aliases (same for properties). Same
// pattern as src/lib/account-resolver.ts. No fuzzy / pg_trgm matching
// in BP-2 — deferred to a later tightening if false-negative rate
// matters.
//
// Every resolver run writes to resolver_review_queue regardless of
// whether it auto-linked — the queue is the audit surface for the
// resolver's decisions. review_status: 'auto_linked' for high-
// confidence direct links, 'pending' for low-confidence / unmatched.

import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import { getServiceClient } from "./supabase";
import { randomUUID } from "node:crypto";
import type { SourceCategory } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

const HEURISTIC_HIGH_CONFIDENCE = 0.9;
const LLM_HIGH_CONFIDENCE = 0.7;
const LLM_TIMEOUT_MS = 20_000;
const LLM_MAX_TOKENS = 400;
const LLM_TEMPERATURE = 0;
const MAX_CANDIDATES_TO_LLM = 5;
const ITEM_FETCH_BATCH = 50;

// Source categories that imply a possible sponsorship event per Spec §2.4.
// Codex round-1 important #5: narrowed from the round-1 set (which
// included capital + investment). Capital and investment are about
// public-company M&A, debt, equity rounds — they can mention brands and
// properties without the item being a sponsorship event, and the LLM
// pre-filter then floods the admin queue with non-sponsorship pending
// rows. BP-6 backfill can still catch any legitimate sponsorship signal
// filed under capital/investment when it walks the historical items;
// admin BP-3 can promote one-offs manually.
const SPONSORSHIP_CATEGORIES: ReadonlySet<SourceCategory> = new Set<SourceCategory>([
  "deals",
  "property",
  "athlete",
  "client",
]);

// Categories where a high-confidence heuristic match alone (without LLM)
// is enough to auto-link. 'deals' is the only inherently sponsorship-
// shaped category — others can name a brand and property without the
// item being a sponsorship event (industry news, leadership move),
// so the LLM's is_sponsorship_event verdict is required.
const HEURISTIC_AUTOLINK_CATEGORIES: ReadonlySet<SourceCategory> = new Set<SourceCategory>([
  "deals",
]);

/**
 * LOCKED VERBATIM TO Spec_Order_5_Brand_Property_Entity_Layer.md §2.5.
 *
 * Same discipline as the §3 synthesis prompt in Order 4 and the §3
 * Oversight Agent prompt in Order 2. Do not paraphrase. Do not edit.
 * If the spec changes, update BOTH this const AND the spec file in
 * the same commit.
 */
export const SPONSORSHIP_RESOLVER_VERBATIM_SYSTEM_PROMPT = `You are the SportsBiz Sponsorship Entity Resolver. You read a single sponsorship-signal item (headline, ai_summary, source_name, published_at) and a candidate set of existing Brand and Property rows pulled by heuristic match. Your job is to decide which Brand the item is about and which Property is being sponsored, returning structured JSON only.

Hard rules:

- Output is a JSON object with the exact shape: \`{ "brand_match": { "brand_id": "<id or null>", "confidence": 0..1, "rationale": "<one sentence>" }, "property_match": { "property_id": "<id or null>", "confidence": 0..1, "rationale": "<one sentence>" }, "is_sponsorship_event": true | false }\`. No prose outside the JSON.
- Return \`brand_id: null\` when none of the candidates is a confident match. Do not invent IDs. Do not match a candidate when the headline is about a different brand.
- Return \`is_sponsorship_event: false\` if the item is unrelated to a sponsorship transaction (e.g. it is industry news, regulatory news, or a personnel move). The downstream pipeline will skip resolution for non-sponsorship items.
- Confidence is a 0 to 1 float. Be conservative. Below 0.7 is "low confidence" downstream and will be queued for admin review rather than auto-linked.
- Rationale must cite specific tokens from the item. Generic rationales like "matches the brand name" are not acceptable; cite the actual phrase.
- Do not propose new Brand or Property rows in this output. Creation of new canonical rows is an admin-only action; this resolver only matches against existing rows.`;

/**
 * Additive task-scoping. NOT part of the verbatim §2.5 prompt. Pins
 * the wire format and reiterates "no prose outside JSON" so
 * parseResolverResponse has something deterministic to validate.
 */
const RESOLVER_TASK_SCOPING_BLOCK = `Task scoping (additive — does not override the verbatim §2.5 block above):

- The next user message contains: the item's headline, ai_summary, source_name, published_at, source_category; then BRAND_CANDIDATES (with id, canonical_name, aliases); then PROPERTY_CANDIDATES (same shape). IDs are the only valid match outputs.
- Output exactly one JSON object matching the §2.5 shape. No code fence. No preamble. No explanation. The first character of your response must be \`{\` and the last must be \`}\`.`;

interface BrandRow {
  id: string;
  canonical_name: string;
  aliases: string[];
}
interface PropertyRow {
  id: string;
  canonical_name: string;
  aliases: string[];
}
interface ItemRow {
  id: string;
  headline: string;
  ai_summary: string | null;
  source_name: string | null;
  source_category: SourceCategory;
  published_at: string | null;
}
interface Candidate<T extends BrandRow | PropertyRow> {
  row: T;
  match_text: string;
  confidence: number;
}

export interface ResolverStats {
  scanned: number;
  skipped_category: number;
  // Renamed from skipped_existing_pending in round-3: hasReviewRowForItem
  // now skips when ANY machine-written row (pending OR auto_linked)
  // exists for the item, so the prior name was stale.
  skipped_existing_review: number;
  auto_linked: number;
  queued_pending: number;
  llm_invoked: number;
  not_sponsorship_event: number;
  errors: number;
  // BP-6 round-2: the run's correlation_id flows back so callers
  // (BP-6 wrapper) can stamp it on their own audit row, joining the
  // resolver's per-batch audit_log entry to the wrapper's per-batch
  // audit_log entry without re-querying.
  correlation_id: string;
}

/**
 * Optional knobs on resolveSponsorshipEntities.
 *
 * - allowAutoLink (default true): forward path (BP-2) keeps high-
 *   confidence deals/LLM matches calling the resolver_auto_link RPC
 *   which performs canonical writes. BP-6 historical backfill MUST
 *   pass `false` so every decision lands in resolver_review_queue
 *   as a pending row instead — historical items go through admin
 *   approval, not autopilot. When false, the would-be auto-link is
 *   converted into a pending review row carrying the SAME candidate
 *   brand/property IDs and confidences, so admin sees the resolver's
 *   intent and can approve in one click via BP-3.
 */
export interface ResolverOptions {
  allowAutoLink?: boolean;
}

// Word-boundary matcher reused from src/lib/account-resolver.ts.
function buildMatcher(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i");
}

function heuristicMatch<T extends BrandRow | PropertyRow>(
  haystack: string,
  rows: T[]
): Candidate<T>[] {
  const hits: Candidate<T>[] = [];
  for (const row of rows) {
    // Try canonical name first.
    if (buildMatcher(row.canonical_name).test(haystack)) {
      hits.push({ row, match_text: row.canonical_name, confidence: 1.0 });
      continue;
    }
    // Then aliases — each alias is its own boundary check; first hit wins.
    for (const alias of row.aliases || []) {
      if (buildMatcher(alias).test(haystack)) {
        hits.push({ row, match_text: alias, confidence: 0.9 });
        break;
      }
    }
  }
  // Sort by confidence desc, then longest match (more specific wins ties).
  hits.sort(
    (a, b) =>
      b.confidence - a.confidence || b.match_text.length - a.match_text.length
  );
  return hits;
}

interface LlmResolveResult {
  status: "ok" | "timeout" | "parse_error" | "error";
  brand_id: string | null;
  brand_confidence: number;
  brand_rationale: string;
  property_id: string | null;
  property_confidence: number;
  property_rationale: string;
  is_sponsorship_event: boolean;
}

function emptyLlmResult(status: LlmResolveResult["status"]): LlmResolveResult {
  return {
    status,
    brand_id: null,
    brand_confidence: 0,
    brand_rationale: "",
    property_id: null,
    property_confidence: 0,
    property_rationale: "",
    is_sponsorship_event: false,
  };
}

function buildResolverUserPrompt(
  item: ItemRow,
  brandCandidates: BrandRow[],
  propertyCandidates: PropertyRow[]
): string {
  const brandsBlock = brandCandidates
    .map(
      (b) =>
        `- id: ${b.id}\n  canonical_name: ${b.canonical_name}\n  aliases: ${JSON.stringify(b.aliases)}`
    )
    .join("\n");
  const propertiesBlock = propertyCandidates
    .map(
      (p) =>
        `- id: ${p.id}\n  canonical_name: ${p.canonical_name}\n  aliases: ${JSON.stringify(p.aliases)}`
    )
    .join("\n");
  return [
    "ITEM:",
    `headline: ${item.headline}`,
    `ai_summary: ${item.ai_summary ?? ""}`,
    `source_name: ${item.source_name ?? ""}`,
    `published_at: ${item.published_at ?? ""}`,
    `source_category: ${item.source_category}`,
    "",
    `BRAND_CANDIDATES (${brandCandidates.length}):`,
    brandsBlock || "(none)",
    "",
    `PROPERTY_CANDIDATES (${propertyCandidates.length}):`,
    propertiesBlock || "(none)",
    "",
    "Emit the verdict object now. STRICT JSON only.",
  ].join("\n");
}

function parseResolverResponse(
  text: string,
  brandIds: Set<string>,
  propertyIds: Set<string>
): LlmResolveResult {
  const trimmed = text.trim();
  if (trimmed[0] !== "{" || trimmed[trimmed.length - 1] !== "}") {
    return emptyLlmResult("parse_error");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return emptyLlmResult("parse_error");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return emptyLlmResult("parse_error");
  }
  // Strict structural validation. Codex round-1 important #6 + round-2
  // important #4: §2.5 specifies the EXACT JSON shape. Missing, wrong-
  // typed, OR extra fields all return parse_error. The model is told
  // to emit exactly the documented shape — drift is malformed.
  const obj = parsed as Record<string, unknown>;
  const EXPECTED_TOP_KEYS: ReadonlySet<string> = new Set([
    "brand_match",
    "property_match",
    "is_sponsorship_event",
  ]);
  for (const k of Object.keys(obj)) {
    if (!EXPECTED_TOP_KEYS.has(k)) return emptyLlmResult("parse_error");
  }
  if (
    typeof obj.brand_match !== "object" ||
    obj.brand_match === null ||
    Array.isArray(obj.brand_match)
  ) {
    return emptyLlmResult("parse_error");
  }
  if (
    typeof obj.property_match !== "object" ||
    obj.property_match === null ||
    Array.isArray(obj.property_match)
  ) {
    return emptyLlmResult("parse_error");
  }
  if (typeof obj.is_sponsorship_event !== "boolean") {
    return emptyLlmResult("parse_error");
  }
  const brandMatch = obj.brand_match as Record<string, unknown>;
  const propertyMatch = obj.property_match as Record<string, unknown>;
  const EXPECTED_BRAND_KEYS: ReadonlySet<string> = new Set([
    "brand_id",
    "confidence",
    "rationale",
  ]);
  for (const k of Object.keys(brandMatch)) {
    if (!EXPECTED_BRAND_KEYS.has(k)) return emptyLlmResult("parse_error");
  }
  const EXPECTED_PROPERTY_KEYS: ReadonlySet<string> = new Set([
    "property_id",
    "confidence",
    "rationale",
  ]);
  for (const k of Object.keys(propertyMatch)) {
    if (!EXPECTED_PROPERTY_KEYS.has(k)) return emptyLlmResult("parse_error");
  }
  // brand_id and property_id can be null per §2.5 ("Return brand_id: null
  // when none of the candidates is a confident match"). Confidence must
  // be a number. Rationale is optional text.
  const rawBrandId = brandMatch.brand_id;
  if (rawBrandId !== null && typeof rawBrandId !== "string") {
    return emptyLlmResult("parse_error");
  }
  if (typeof brandMatch.confidence !== "number") {
    return emptyLlmResult("parse_error");
  }
  const rawPropertyId = propertyMatch.property_id;
  if (rawPropertyId !== null && typeof rawPropertyId !== "string") {
    return emptyLlmResult("parse_error");
  }
  if (typeof propertyMatch.confidence !== "number") {
    return emptyLlmResult("parse_error");
  }

  // Invented IDs (LLM returns an ID not in the candidate set) get
  // filtered to null. The model is told "Do not invent IDs" but defense
  // in depth: only IDs we sent in the candidate set count.
  const brandId =
    typeof rawBrandId === "string" && brandIds.has(rawBrandId) ? rawBrandId : null;
  const propertyId =
    typeof rawPropertyId === "string" && propertyIds.has(rawPropertyId)
      ? rawPropertyId
      : null;

  return {
    status: "ok",
    brand_id: brandId,
    brand_confidence: clampConfidence(brandMatch.confidence),
    brand_rationale:
      typeof brandMatch.rationale === "string" ? brandMatch.rationale.slice(0, 600) : "",
    property_id: propertyId,
    property_confidence: clampConfidence(propertyMatch.confidence),
    property_rationale:
      typeof propertyMatch.rationale === "string"
        ? propertyMatch.rationale.slice(0, 600)
        : "",
    is_sponsorship_event: obj.is_sponsorship_event,
  };
}

function clampConfidence(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

async function callResolverLlm(
  item: ItemRow,
  brandCandidates: BrandRow[],
  propertyCandidates: PropertyRow[]
): Promise<LlmResolveResult> {
  const userText = buildResolverUserPrompt(item, brandCandidates, propertyCandidates);
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), LLM_TIMEOUT_MS);

  const brandIds = new Set(brandCandidates.map((b) => b.id));
  const propertyIds = new Set(propertyCandidates.map((p) => p.id));

  try {
    const response = await claude.messages.create(
      {
        model: MODEL,
        max_tokens: LLM_MAX_TOKENS,
        temperature: LLM_TEMPERATURE,
        system: [
          { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
          { type: "text", text: SPONSORSHIP_RESOLVER_VERBATIM_SYSTEM_PROMPT },
          { type: "text", text: RESOLVER_TASK_SCOPING_BLOCK },
        ],
        messages: [{ role: "user", content: userText }],
      },
      { signal: abortController.signal }
    );
    clearTimeout(timeoutHandle);
    const text = response.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    return parseResolverResponse(text, brandIds, propertyIds);
  } catch (e: unknown) {
    clearTimeout(timeoutHandle);
    const isAbort =
      (e instanceof Error && (e.name === "AbortError" || /abort/i.test(e.message))) ||
      abortController.signal.aborted;
    if (!isAbort) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[sponsorship_resolver] llm error:", msg);
    }
    return emptyLlmResult(isAbort ? "timeout" : "error");
  }
}

/**
 * Atomic find-or-create-sponsorship + append source item + write
 * auto_linked audit row. Backed by the resolver_auto_link RPC defined
 * in supabase/migrations/0019_brand_property_resolver_invariants.sql.
 * Codex round-1 blocker #1: the prior two-step (auto-link, then queue
 * row) could leave a canonical sponsorship change with no audit row if
 * the queue write failed. The RPC closes this in one transaction.
 * Also closes important #1 (lexical status ordering replaced by an
 * explicit CASE in the RPC) and important #2 (concurrent rumored-row
 * duplicates blocked by the new unique partial index).
 *
 * Returns true when the RPC succeeded AND produced a sponsorship_id,
 * false otherwise. The caller increments stats accordingly.
 */
async function autoLinkSponsorship(
  brandId: string,
  propertyId: string,
  itemId: string,
  correlationId: string,
  brandConfidence: number,
  propertyConfidence: number,
  usedLlm: boolean,
  brandRationale: string,
  propertyRationale: string,
  supa: ServiceClient
): Promise<boolean> {
  const { data, error } = await supa.rpc("resolver_auto_link", {
    p_brand_id: brandId,
    p_property_id: propertyId,
    p_item_id: itemId,
    p_correlation_id: correlationId,
    p_brand_confidence: brandConfidence,
    p_property_confidence: propertyConfidence,
    p_used_llm: usedLlm,
    p_brand_rationale: brandRationale,
    p_property_rationale: propertyRationale,
  });
  if (error) {
    console.warn("[sponsorship_resolver] auto-link RPC error:", error.message);
    return false;
  }
  // RPC returns the sponsorship_id (uuid) or null on internal failure.
  return typeof data === "string" && data.length > 0;
}

/**
 * Write a 'pending' row into resolver_review_queue. Used for all non-
 * auto-link paths (auto-link is atomic via the RPC above). Returns true
 * on success, false on DB error. Codex round-1 blocker #1: caller must
 * check the return value and increment errors on failure rather than
 * silently moving on.
 *
 * The new unique partial index (0019) blocks duplicate pending rows for
 * the same source_item_id; concurrent inserts that lose the race get a
 * unique-violation error, which surfaces as a returned false here.
 */
async function writePendingQueueRow(
  supa: ServiceClient,
  row: {
    source_item_id: string;
    candidate_brand_id: string | null;
    candidate_property_id: string | null;
    brand_match_confidence: number | null;
    property_match_confidence: number | null;
    resolver_used_llm: boolean;
    llm_rationale_brand: string | null;
    llm_rationale_property: string | null;
    is_sponsorship_event: boolean | null;
    resolver_correlation_id: string;
  }
): Promise<boolean> {
  const { error } = await supa
    .from("resolver_review_queue")
    .insert({ ...row, candidate_sponsorship_id: null, review_status: "pending" });
  if (error) {
    // Unique-violation on (source_item_id, review_status='pending') is
    // benign — a concurrent run got there first. Anything else is a real
    // error. We can't easily detect the unique-violation by message
    // alone in supabase-js, but Postgres surfaces it as code 23505. The
    // caller treats false as an error increment; a duplicate-pending
    // race is rare in practice (single-threaded cron) so over-counting
    // is acceptable.
    console.warn("[sponsorship_resolver] queue write error:", error.message);
    return false;
  }
  return true;
}

/**
 * Write one batch-level audit_log row per resolver invocation. Spec §3
 * "Resolver decisions are auditable. Same audit pattern as the curator
 * from Ask DeepIntel."
 *
 * Called at the end of every successful run AND on early-failure paths
 * (brands/properties fetch error) so a batch is never silently lost.
 * Codex round-3 important #4: aggregate-only audit on early failures
 * lost per-item forensics for the affected itemIds. Now includes the
 * full itemIds list when an early failure aborts before the per-item
 * loop runs.
 */
async function writeBatchAuditLog(
  supa: ServiceClient,
  correlationId: string,
  itemIds: string[],
  stats: ResolverStats,
  skippedCategoryItemIds: string[],
  skippedExistingReviewItemIds: string[],
  durationMs: number,
  failureReason: string | null
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "sponsorship_resolver",
      tool: "resolve_sponsorship_entities",
      args: {
        resolver_correlation_id: correlationId,
        item_count: itemIds.length,
        scanned: stats.scanned,
        skipped_category: stats.skipped_category,
        skipped_existing_review: stats.skipped_existing_review,
        auto_linked: stats.auto_linked,
        queued_pending: stats.queued_pending,
        llm_invoked: stats.llm_invoked,
        not_sponsorship_event: stats.not_sponsorship_event,
        errors: stats.errors,
        duration_ms: durationMs,
        skipped_category_item_ids: skippedCategoryItemIds,
        skipped_existing_review_item_ids: skippedExistingReviewItemIds,
        // Codex round-3 important #4: on early-failure paths (fetch
        // error before iteration), include the input itemIds so the
        // audit row carries the per-item context even when no per-
        // item review_queue rows were written.
        early_failure_reason: failureReason,
        input_item_ids: failureReason ? itemIds : null,
      },
      security_flags: [],
    });
    if (error) {
      console.warn("[sponsorship_resolver] audit_log insert error:", error.message);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[sponsorship_resolver] audit_log insert threw:", msg);
  }
}

/**
 * Look up whether the resolver has already decided on this item — any
 * 'pending' OR 'auto_linked' row blocks re-processing. Codex round-1
 * blocker #2: prior check only looked at 'pending', so items already
 * auto_linked could be re-processed and produce duplicate audit rows.
 * Approved / rejected statuses do NOT block — those are human verbs
 * the admin uses to dispose of a queue row, and a later resolver run
 * over the same item is allowed to surface a new decision the admin
 * reviews afresh.
 */
async function hasReviewRowForItem(
  itemId: string,
  supa: ServiceClient
): Promise<boolean> {
  const { data, error } = await supa
    .from("resolver_review_queue")
    .select("id")
    .eq("source_item_id", itemId)
    .in("review_status", ["pending", "auto_linked"])
    .limit(1);
  if (error) {
    console.warn("[sponsorship_resolver] dedup check error:", error.message);
    return false; // fail-open: better to risk a duplicate (blocked by the
                  // unique index anyway) than miss a legitimate run.
  }
  return ((data as unknown[] | null) ?? []).length > 0;
}

/**
 * Resolve sponsorship entities for a batch of items. Called from
 * reasoner.ts after newly-inserted items have been scored + persisted.
 * Returns aggregate stats; never throws to the caller.
 *
 * Audit posture (Spec §3 "Resolver decisions are auditable"):
 *   - Per-item: every resolver decision lands in resolver_review_queue
 *     (status 'auto_linked' or 'pending'). Skip-by-category does NOT
 *     write a queue row (the queue is the admin worklist for items that
 *     need attention, not a generic per-item decision log).
 *   - Per-batch: one audit_log row at the end with aggregate stats and
 *     the correlation_id, parallel to the Ask Curator audit pattern.
 *     Category-skip counts and other ephemeral decisions live there.
 */
export async function resolveSponsorshipEntities(
  itemIds: string[],
  supa: ServiceClient = getServiceClient(),
  options: ResolverOptions = {}
): Promise<ResolverStats> {
  const t0 = Date.now();
  const allowAutoLink = options.allowAutoLink !== false;
  const correlationId = randomUUID();
  const stats: ResolverStats = {
    scanned: 0,
    skipped_category: 0,
    skipped_existing_review: 0,
    auto_linked: 0,
    queued_pending: 0,
    llm_invoked: 0,
    not_sponsorship_event: 0,
    errors: 0,
    correlation_id: correlationId,
  };
  // Codex round-2 important #3: capture per-item provenance for the
  // decisions that DON'T produce a resolver_review_queue row, so the
  // batch audit_log entry below can reconstruct per-item forensics.
  // Items that DO get queue rows are auditable via the
  // resolver_correlation_id + resolver_review_queue rows directly.
  const skippedCategoryItemIds: string[] = [];
  const skippedExistingReviewItemIds: string[] = [];
  if (itemIds.length === 0) return stats;

  // correlationId is generated at the top of the function so it lives
  // in `stats` for callers that need to join the resolver's audit row
  // to their own. BP-6 wrapper relies on this.

  // Fetch brands + properties once for the batch.
  const { data: brandRows, error: brandsErr } = await supa
    .from("brands")
    .select("id, canonical_name, aliases")
    .eq("is_deleted", false);
  if (brandsErr) {
    console.warn("[sponsorship_resolver] brands fetch error:", brandsErr.message);
    stats.errors = 1;
    await writeBatchAuditLog(
      supa,
      correlationId,
      itemIds,
      stats,
      skippedCategoryItemIds,
      skippedExistingReviewItemIds,
      Date.now() - t0,
      `brands_fetch_error: ${brandsErr.message}`
    );
    return stats;
  }
  const { data: propertyRows, error: propsErr } = await supa
    .from("properties")
    .select("id, canonical_name, aliases")
    .eq("is_deleted", false);
  if (propsErr) {
    console.warn("[sponsorship_resolver] properties fetch error:", propsErr.message);
    stats.errors = 1;
    await writeBatchAuditLog(
      supa,
      correlationId,
      itemIds,
      stats,
      skippedCategoryItemIds,
      skippedExistingReviewItemIds,
      Date.now() - t0,
      `properties_fetch_error: ${propsErr.message}`
    );
    return stats;
  }
  const brands = (brandRows as BrandRow[] | null) ?? [];
  const properties = (propertyRows as PropertyRow[] | null) ?? [];

  // Codex round-1 blocker #3: do NOT early-return when canonical tables
  // are empty. The PR's stated decision tree promises a queue row for
  // every sponsorship-relevant item, regardless of whether the heuristic
  // had anything to match against. With empty entity tables we'll write
  // a pending row with all-null candidates and skip the LLM (no point
  // calling it with zero candidates). Admin reviews and either creates
  // canonical Brand/Property rows or marks the item rejected.

  // Pull items in chunks (PostgREST URL cap).
  for (let i = 0; i < itemIds.length; i += ITEM_FETCH_BATCH) {
    const chunk = itemIds.slice(i, i + ITEM_FETCH_BATCH);
    const { data, error } = await supa
      .from("items")
      .select("id, headline, ai_summary, source_name, source_category, published_at")
      .in("id", chunk);
    if (error) {
      console.warn(`[sponsorship_resolver] items fetch chunk ${i}: ${error.message}`);
      stats.errors++;
      continue;
    }
    const items = (data as ItemRow[] | null) ?? [];

    for (const item of items) {
      stats.scanned++;
      if (!SPONSORSHIP_CATEGORIES.has(item.source_category)) {
        stats.skipped_category++;
        skippedCategoryItemIds.push(item.id);
        continue;
      }
      if (await hasReviewRowForItem(item.id, supa)) {
        stats.skipped_existing_review++;
        skippedExistingReviewItemIds.push(item.id);
        continue;
      }

      const haystack = `${item.headline}\n${item.ai_summary ?? ""}`;
      const brandHits = heuristicMatch(haystack, brands);
      const propertyHits = heuristicMatch(haystack, properties);

      const topBrand = brandHits[0];
      const topProperty = propertyHits[0];

      // High-confidence heuristic + deals category: skip LLM. Forward
      // path (allowAutoLink=true) calls the atomic resolver_auto_link
      // RPC for canonical promotion. BP-6 historical backfill
      // (allowAutoLink=false) converts the would-be auto-link into a
      // pending queue row carrying the same candidate IDs + heuristic
      // confidences, so admin sees the resolver's intent in BP-3 and
      // can approve in one click.
      if (
        HEURISTIC_AUTOLINK_CATEGORIES.has(item.source_category) &&
        topBrand &&
        topProperty &&
        topBrand.confidence >= HEURISTIC_HIGH_CONFIDENCE &&
        topProperty.confidence >= HEURISTIC_HIGH_CONFIDENCE
      ) {
        if (allowAutoLink) {
          const ok = await autoLinkSponsorship(
            topBrand.row.id,
            topProperty.row.id,
            item.id,
            correlationId,
            topBrand.confidence,
            topProperty.confidence,
            /* usedLlm */ false,
            /* brandRationale */ "",
            /* propertyRationale */ "",
            supa
          );
          if (ok) stats.auto_linked++;
          else stats.errors++;
        } else {
          const wrote = await writePendingQueueRow(supa, {
            source_item_id: item.id,
            candidate_brand_id: topBrand.row.id,
            candidate_property_id: topProperty.row.id,
            brand_match_confidence: topBrand.confidence,
            property_match_confidence: topProperty.confidence,
            resolver_used_llm: false,
            llm_rationale_brand: null,
            llm_rationale_property: null,
            is_sponsorship_event: true,
            resolver_correlation_id: correlationId,
          });
          if (wrote) stats.queued_pending++;
          else stats.errors++;
        }
        continue;
      }

      // Otherwise: LLM fallback over top heuristic candidates.
      const brandCandidates = brandHits.slice(0, MAX_CANDIDATES_TO_LLM).map((h) => h.row);
      const propertyCandidates = propertyHits.slice(0, MAX_CANDIDATES_TO_LLM).map((h) => h.row);

      // If both candidate lists are empty, no point invoking the LLM.
      // Queue as pending so admin sees the item and can curate.
      if (brandCandidates.length === 0 && propertyCandidates.length === 0) {
        const wrote = await writePendingQueueRow(supa, {
          source_item_id: item.id,
          candidate_brand_id: null,
          candidate_property_id: null,
          brand_match_confidence: null,
          property_match_confidence: null,
          resolver_used_llm: false,
          llm_rationale_brand: null,
          llm_rationale_property: null,
          is_sponsorship_event: null,
          resolver_correlation_id: correlationId,
        });
        if (wrote) stats.queued_pending++;
        else stats.errors++;
        continue;
      }

      const llm = await callResolverLlm(item, brandCandidates, propertyCandidates);
      stats.llm_invoked++;

      if (llm.status !== "ok") {
        // Infrastructure failure on LLM call: queue pending with heuristic
        // candidates so the item isn't lost. Admin reviews.
        const wrote = await writePendingQueueRow(supa, {
          source_item_id: item.id,
          candidate_brand_id: topBrand?.row.id ?? null,
          candidate_property_id: topProperty?.row.id ?? null,
          brand_match_confidence: topBrand?.confidence ?? null,
          property_match_confidence: topProperty?.confidence ?? null,
          resolver_used_llm: true,
          llm_rationale_brand: null,
          llm_rationale_property: null,
          is_sponsorship_event: null,
          resolver_correlation_id: correlationId,
        });
        if (wrote) stats.queued_pending++;
        stats.errors++;
        continue;
      }

      if (!llm.is_sponsorship_event) {
        const wrote = await writePendingQueueRow(supa, {
          source_item_id: item.id,
          candidate_brand_id: llm.brand_id,
          candidate_property_id: llm.property_id,
          brand_match_confidence: llm.brand_confidence,
          property_match_confidence: llm.property_confidence,
          resolver_used_llm: true,
          llm_rationale_brand: llm.brand_rationale || null,
          llm_rationale_property: llm.property_rationale || null,
          is_sponsorship_event: false,
          resolver_correlation_id: correlationId,
        });
        if (wrote) stats.not_sponsorship_event++;
        else stats.errors++;
        continue;
      }

      const bothHighConfidence =
        llm.brand_id !== null &&
        llm.property_id !== null &&
        llm.brand_confidence >= LLM_HIGH_CONFIDENCE &&
        llm.property_confidence >= LLM_HIGH_CONFIDENCE;

      if (bothHighConfidence) {
        // Forward path: auto-link via atomic RPC. BP-6 historical
        // backfill (allowAutoLink=false) falls through to the pending
        // queue write below, preserving the LLM verdict + confidences
        // for admin review.
        if (allowAutoLink) {
          const ok = await autoLinkSponsorship(
            llm.brand_id as string,
            llm.property_id as string,
            item.id,
            correlationId,
            llm.brand_confidence,
            llm.property_confidence,
            /* usedLlm */ true,
            llm.brand_rationale,
            llm.property_rationale,
            supa
          );
          if (ok) {
            stats.auto_linked++;
            continue;
          }
          // RPC failed (rare). Fall through to pending so admin sees the
          // LLM verdict and can curate manually.
          stats.errors++;
        }
        // allowAutoLink=false: do not call the RPC. Fall through to
        // pending below so admin sees the verdict + can approve.
      }

      // Low-confidence on at least one side, or auto-link RPC failed.
      // Queue as pending with whatever the LLM produced.
      const wrote = await writePendingQueueRow(supa, {
        source_item_id: item.id,
        candidate_brand_id: llm.brand_id,
        candidate_property_id: llm.property_id,
        brand_match_confidence: llm.brand_confidence,
        property_match_confidence: llm.property_confidence,
        resolver_used_llm: true,
        llm_rationale_brand: llm.brand_rationale || null,
        llm_rationale_property: llm.property_rationale || null,
        is_sponsorship_event: true,
        resolver_correlation_id: correlationId,
      });
      if (wrote) stats.queued_pending++;
      else stats.errors++;
    }
  }

  // Spec §3 "Resolver decisions are auditable. Same audit pattern as
  // the curator from Ask DeepIntel." One audit_log row per batch
  // invocation with the correlation_id and aggregate stats. Per-item
  // decisions live in resolver_review_queue (joinable via
  // resolver_correlation_id). Skip-path item IDs are captured here
  // because they don't produce queue rows.
  await writeBatchAuditLog(
    supa,
    correlationId,
    itemIds,
    stats,
    skippedCategoryItemIds,
    skippedExistingReviewItemIds,
    Date.now() - t0,
    null
  );

  return stats;
}
