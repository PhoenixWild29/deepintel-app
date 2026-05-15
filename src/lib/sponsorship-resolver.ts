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

// Source categories that imply a sponsorship event per Spec §2.4.
const SPONSORSHIP_CATEGORIES: ReadonlySet<SourceCategory> = new Set<SourceCategory>([
  "deals",
  "property",
  "athlete",
  "client",
  "capital",
  "investment",
]);

// Categories where a high-confidence heuristic match alone (without LLM)
// is enough to auto-link. 'deals' is the only inherently sponsorship-
// shaped category — others can name a brand and property without the
// item being a sponsorship event (industry news, M&A, leadership move),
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
  skipped_existing_pending: number;
  auto_linked: number;
  queued_pending: number;
  llm_invoked: number;
  not_sponsorship_event: number;
  errors: number;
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
  const obj = parsed as Record<string, unknown>;
  const brandMatch = (obj.brand_match ?? {}) as Record<string, unknown>;
  const propertyMatch = (obj.property_match ?? {}) as Record<string, unknown>;

  const rawBrandId = brandMatch.brand_id;
  const brandId =
    typeof rawBrandId === "string" && brandIds.has(rawBrandId) ? rawBrandId : null;
  const rawPropertyId = propertyMatch.property_id;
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
    is_sponsorship_event: obj.is_sponsorship_event === true,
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
 * Find an existing sponsorship for the (brand_id, property_id) pair or
 * create a new 'rumored' one. Then append source_item_id to the
 * sponsorship's source_item_ids array (duplicate-free trigger on the
 * column handles re-runs).
 *
 * Returns the resolved sponsorship_id, or null on error.
 */
async function autoLinkSponsorship(
  brandId: string,
  propertyId: string,
  itemId: string,
  supa: ServiceClient
): Promise<string | null> {
  // Prefer active, then most-recent non-deleted row for this Brand × Property.
  const { data: existing, error: findErr } = await supa
    .from("sponsorships")
    .select("id, source_item_ids, status")
    .eq("brand_id", brandId)
    .eq("property_id", propertyId)
    .eq("is_deleted", false)
    .order("status", { ascending: true }) // 'active' < 'rumored' alphabetically
    .order("created_at", { ascending: false })
    .limit(1);
  if (findErr) {
    console.warn("[sponsorship_resolver] find sponsorship error:", findErr.message);
    return null;
  }

  const row = (existing as { id: string; source_item_ids: string[] | null }[] | null)?.[0];
  if (row) {
    const current = row.source_item_ids ?? [];
    if (current.includes(itemId)) return row.id;
    const { error: updErr } = await supa
      .from("sponsorships")
      .update({ source_item_ids: [...current, itemId] })
      .eq("id", row.id);
    if (updErr) {
      console.warn("[sponsorship_resolver] append source_item_id error:", updErr.message);
      return null;
    }
    return row.id;
  }

  // No existing sponsorship — create one as 'rumored' with the item as
  // its first source. designation defaults to 'unspecified' per the
  // BP-1 enum; admin curation can refine it.
  const { data: inserted, error: insErr } = await supa
    .from("sponsorships")
    .insert({
      brand_id: brandId,
      property_id: propertyId,
      designation: "unspecified",
      status: "rumored",
      source_item_ids: [itemId],
    })
    .select("id")
    .single();
  if (insErr || !inserted) {
    console.warn(
      "[sponsorship_resolver] create sponsorship error:",
      insErr?.message ?? "no row returned"
    );
    return null;
  }
  return (inserted as { id: string }).id;
}

/** Write a row into resolver_review_queue. Fail-soft. */
async function writeQueueRow(
  supa: ServiceClient,
  row: {
    source_item_id: string;
    candidate_brand_id: string | null;
    candidate_property_id: string | null;
    candidate_sponsorship_id: string | null;
    brand_match_confidence: number | null;
    property_match_confidence: number | null;
    resolver_used_llm: boolean;
    llm_rationale_brand: string | null;
    llm_rationale_property: string | null;
    is_sponsorship_event: boolean | null;
    review_status: "pending" | "auto_linked" | "rejected";
    resolver_correlation_id: string;
  }
): Promise<void> {
  // 'rejected' requires reviewer + reviewed_at per the lifecycle CHECK
  // (it's a human verb, not a machine outcome). Resolver writes only
  // 'pending' and 'auto_linked'. is_sponsorship_event=false from the LLM
  // is recorded as 'pending' with the verdict captured in the column —
  // admin reviews and applies the human 'rejected' verb.
  const { error } = await supa.from("resolver_review_queue").insert(row);
  if (error) {
    console.warn("[sponsorship_resolver] queue write error:", error.message);
  }
}

/** Look up whether a pending row already exists for this item_id. */
async function hasPendingForItem(
  itemId: string,
  supa: ServiceClient
): Promise<boolean> {
  const { data, error } = await supa
    .from("resolver_review_queue")
    .select("id")
    .eq("source_item_id", itemId)
    .eq("review_status", "pending")
    .limit(1);
  if (error) {
    console.warn("[sponsorship_resolver] dedup check error:", error.message);
    return false; // fail-open on the dedup check; better to double-queue than skip
  }
  return ((data as unknown[] | null) ?? []).length > 0;
}

/**
 * Resolve sponsorship entities for a batch of items. Called from
 * reasoner.ts after newly-inserted items have been scored + persisted.
 * Returns aggregate stats; never throws to the caller.
 */
export async function resolveSponsorshipEntities(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<ResolverStats> {
  const stats: ResolverStats = {
    scanned: 0,
    skipped_category: 0,
    skipped_existing_pending: 0,
    auto_linked: 0,
    queued_pending: 0,
    llm_invoked: 0,
    not_sponsorship_event: 0,
    errors: 0,
  };
  if (itemIds.length === 0) return stats;

  // Fetch brands + properties once for the batch.
  const { data: brandRows, error: brandsErr } = await supa
    .from("brands")
    .select("id, canonical_name, aliases")
    .eq("is_deleted", false);
  if (brandsErr) {
    console.warn("[sponsorship_resolver] brands fetch error:", brandsErr.message);
    return { ...stats, errors: 1 };
  }
  const { data: propertyRows, error: propsErr } = await supa
    .from("properties")
    .select("id, canonical_name, aliases")
    .eq("is_deleted", false);
  if (propsErr) {
    console.warn("[sponsorship_resolver] properties fetch error:", propsErr.message);
    return { ...stats, errors: 1 };
  }
  const brands = (brandRows as BrandRow[] | null) ?? [];
  const properties = (propertyRows as PropertyRow[] | null) ?? [];

  // Empty entity tables = nothing the resolver can do. Skip rather
  // than burn LLM calls.
  if (brands.length === 0 && properties.length === 0) return stats;

  const correlationId = randomUUID();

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
        continue;
      }
      if (await hasPendingForItem(item.id, supa)) {
        stats.skipped_existing_pending++;
        continue;
      }

      const haystack = `${item.headline}\n${item.ai_summary ?? ""}`;
      const brandHits = heuristicMatch(haystack, brands);
      const propertyHits = heuristicMatch(haystack, properties);

      const topBrand = brandHits[0];
      const topProperty = propertyHits[0];

      // High-confidence heuristic + deals category: skip LLM, auto-link.
      if (
        HEURISTIC_AUTOLINK_CATEGORIES.has(item.source_category) &&
        topBrand &&
        topProperty &&
        topBrand.confidence >= HEURISTIC_HIGH_CONFIDENCE &&
        topProperty.confidence >= HEURISTIC_HIGH_CONFIDENCE
      ) {
        const sponsorshipId = await autoLinkSponsorship(
          topBrand.row.id,
          topProperty.row.id,
          item.id,
          supa
        );
        if (sponsorshipId) {
          await writeQueueRow(supa, {
            source_item_id: item.id,
            candidate_brand_id: topBrand.row.id,
            candidate_property_id: topProperty.row.id,
            candidate_sponsorship_id: sponsorshipId,
            brand_match_confidence: topBrand.confidence,
            property_match_confidence: topProperty.confidence,
            resolver_used_llm: false,
            llm_rationale_brand: null,
            llm_rationale_property: null,
            is_sponsorship_event: true,
            review_status: "auto_linked",
            resolver_correlation_id: correlationId,
          });
          stats.auto_linked++;
        } else {
          stats.errors++;
        }
        continue;
      }

      // Otherwise: LLM fallback over top heuristic candidates.
      const brandCandidates = brandHits.slice(0, MAX_CANDIDATES_TO_LLM).map((h) => h.row);
      const propertyCandidates = propertyHits.slice(0, MAX_CANDIDATES_TO_LLM).map((h) => h.row);

      // If both candidate lists are empty, no point invoking the LLM.
      // Queue as pending so admin sees the item and can curate.
      if (brandCandidates.length === 0 && propertyCandidates.length === 0) {
        await writeQueueRow(supa, {
          source_item_id: item.id,
          candidate_brand_id: null,
          candidate_property_id: null,
          candidate_sponsorship_id: null,
          brand_match_confidence: null,
          property_match_confidence: null,
          resolver_used_llm: false,
          llm_rationale_brand: null,
          llm_rationale_property: null,
          is_sponsorship_event: null,
          review_status: "pending",
          resolver_correlation_id: correlationId,
        });
        stats.queued_pending++;
        continue;
      }

      const llm = await callResolverLlm(item, brandCandidates, propertyCandidates);
      stats.llm_invoked++;

      if (llm.status !== "ok") {
        // Infrastructure failure on LLM call: queue pending with heuristic
        // candidates so the item isn't lost. Admin reviews.
        await writeQueueRow(supa, {
          source_item_id: item.id,
          candidate_brand_id: topBrand?.row.id ?? null,
          candidate_property_id: topProperty?.row.id ?? null,
          candidate_sponsorship_id: null,
          brand_match_confidence: topBrand?.confidence ?? null,
          property_match_confidence: topProperty?.confidence ?? null,
          resolver_used_llm: true,
          llm_rationale_brand: null,
          llm_rationale_property: null,
          is_sponsorship_event: null,
          review_status: "pending",
          resolver_correlation_id: correlationId,
        });
        stats.queued_pending++;
        stats.errors++;
        continue;
      }

      if (!llm.is_sponsorship_event) {
        await writeQueueRow(supa, {
          source_item_id: item.id,
          candidate_brand_id: llm.brand_id,
          candidate_property_id: llm.property_id,
          candidate_sponsorship_id: null,
          brand_match_confidence: llm.brand_confidence,
          property_match_confidence: llm.property_confidence,
          resolver_used_llm: true,
          llm_rationale_brand: llm.brand_rationale || null,
          llm_rationale_property: llm.property_rationale || null,
          is_sponsorship_event: false,
          review_status: "pending",
          resolver_correlation_id: correlationId,
        });
        stats.not_sponsorship_event++;
        continue;
      }

      const bothHighConfidence =
        llm.brand_id !== null &&
        llm.property_id !== null &&
        llm.brand_confidence >= LLM_HIGH_CONFIDENCE &&
        llm.property_confidence >= LLM_HIGH_CONFIDENCE;

      if (bothHighConfidence) {
        const sponsorshipId = await autoLinkSponsorship(
          llm.brand_id as string,
          llm.property_id as string,
          item.id,
          supa
        );
        if (sponsorshipId) {
          await writeQueueRow(supa, {
            source_item_id: item.id,
            candidate_brand_id: llm.brand_id,
            candidate_property_id: llm.property_id,
            candidate_sponsorship_id: sponsorshipId,
            brand_match_confidence: llm.brand_confidence,
            property_match_confidence: llm.property_confidence,
            resolver_used_llm: true,
            llm_rationale_brand: llm.brand_rationale || null,
            llm_rationale_property: llm.property_rationale || null,
            is_sponsorship_event: true,
            review_status: "auto_linked",
            resolver_correlation_id: correlationId,
          });
          stats.auto_linked++;
          continue;
        }
        // Auto-link DB failed: fall through to pending queue with the
        // LLM verdict captured for admin context.
        stats.errors++;
      }

      // Low-confidence on at least one side, or auto-link DB write failed.
      // Queue as pending with whatever the LLM produced.
      await writeQueueRow(supa, {
        source_item_id: item.id,
        candidate_brand_id: llm.brand_id,
        candidate_property_id: llm.property_id,
        candidate_sponsorship_id: null,
        brand_match_confidence: llm.brand_confidence,
        property_match_confidence: llm.property_confidence,
        resolver_used_llm: true,
        llm_rationale_brand: llm.brand_rationale || null,
        llm_rationale_property: llm.property_rationale || null,
        is_sponsorship_event: true,
        review_status: "pending",
        resolver_correlation_id: correlationId,
      });
      stats.queued_pending++;
    }
  }

  return stats;
}
