// Ambush Radar AR-3 detector.
//
// Runs after newly scored items are persisted. It gates items against the
// tracked Ambush Radar properties, asks a strict classifier about at most 20
// candidates per invocation, and writes only pending review candidates.

import { randomUUID } from "node:crypto";
import { captureSignalAssets } from "./ambush-asset-capture";
import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import { getServiceClient } from "./supabase";

type ServiceClient = ReturnType<typeof getServiceClient>;
type AmbushGrade = "weak" | "strong" | "strongest";
type ClassifierStatus = "ok" | "timeout" | "parse_error" | "error";
type MatchKind = "property" | "official" | "watchlist";

const ITEM_FETCH_BATCH = 50;
const MAX_PER_RUN = 20;
const CLASSIFIER_CONCURRENCY = 4;
const LLM_TIMEOUT_MS = 20_000;
const LLM_MAX_TOKENS = 800;
const LLM_TEMPERATURE = 0;
const GRADES: readonly AmbushGrade[] = ["weak", "strong", "strongest"];

export const AMBUSH_CLASSIFIER_VERBATIM_SYSTEM_PROMPT = `You are the SportsBiz Ambush Marketing Classifier. You read a single news or social item (headline, ai_summary, source_name, published_at) together with a list of TRACKED_PROPERTIES, each describing a sponsored property, its category, and the official rights-holder. You decide whether the item describes a NON-SPONSOR brand exploiting one of those properties, and if so, grade it. Return structured JSON only.

Definitions:
- Ambush marketing is activity by a brand that is NOT the official sponsor of the property in the relevant category that creates an association, in the audience's mind, between that brand and the property, regardless of whether any trademark is used. The harm measured is mindshare and share of voice stolen from the official sponsor.
- A brand that IS the official rights-holder for a category can never be the ambusher for that category.

Hard rules:
- Output one JSON object with this exact shape: { "is_ambush": true|false, "category_id": "<one of the provided category ids, or empty string>", "ambusher": "<brand name or empty string>", "grade": "weak"|"strong"|"strongest", "confidence": 0..1, "usage_type": "<short phrase>", "assets": "<short phrase>", "geography": "<short phrase>", "platform": "<short phrase>", "reasoning": "<two to four sentences citing specific tokens from the item>", "provenance": [ { "channel": "<source or channel>", "verified": true|false, "note": "<short>" } ], "corroboration": "<one sentence>" }. No prose outside the JSON.
- Return is_ambush:false (category_id empty, ambusher empty, grade "weak", confidence 0) when the item is not a non-sponsor exploiting a tracked property: for example it is about the official sponsor itself, unrelated industry news, or organic user content with no brand orchestration.
- Grade by pattern strength: weak = diffuse or largely legitimate visibility; strong = a real, corroborated single-event or single-channel capture; strongest = sustained, coordinated, multi-market, or clearly brand-orchestrated, possibly legally shielded.
- Confidence is a 0 to 1 float. Be conservative. A single unverified social post is low confidence.
- Provenance must trace the signal to its origin. Mark verified:true only for the brand's owned or verified channels or established press; mark verified:false for anonymous or unaffiliated accounts.
- reasoning must cite specific phrases from the item. Generic rationales are not acceptable.
- You are producing a review candidate that a human confirms, never a published accusation. Do not invent facts not supported by the item.`;

const AMBUSH_TASK_SCOPING_BLOCK = `Task scoping (additive; does not override the verbatim classifier block above):

- For this specialized classifier call, the exact JSON schema in the Ambush classifier block replaces any general Reasoner output schema in the cached context.
- The next user message contains the item fields followed by TRACKED_PROPERTIES. Each tracked property has category_id, label, property, and official.
- KNOWN_COMPETITORS lists brands tracked for the category; prefer attributing the ambusher to a listed brand when the item supports it, but never force a match.
- category_id must be one of the provided ids or an empty string.
- Output exactly one JSON object. No code fence. No preamble. No explanation. The first character must be { and the last character must be }.`;

interface TrackedCategory {
  id: string;
  label: string;
  property: string;
  official: string;
  context_terms: string[];
}

interface TrackedWatchlistBrand {
  category_id: string;
  brand: string;
  aliases: string[];
}

interface ItemMatch {
  kind: MatchKind;
  categoryIds: string[];
}

interface Candidate {
  item: ItemRow;
  categoryIds: string[];
}

interface ItemRow {
  id: string;
  url: string | null;
  headline: string;
  ai_summary: string | null;
  source_name: string | null;
  published_at: string | null;
}

interface AmbushProvenance {
  channel: string;
  verified: boolean;
  note: string;
}

interface ClassifierResult {
  status: ClassifierStatus;
  is_ambush: boolean;
  category_id: string;
  ambusher: string;
  grade: AmbushGrade;
  confidence: number;
  usage_type: string;
  assets: string;
  geography: string;
  platform: string;
  reasoning: string;
  provenance: AmbushProvenance[];
  corroboration: string;
}

export interface AmbushDetectStats {
  scanned: number;
  skipped_no_property: number;
  watchlist_matched: number;
  candidates: number;
  llm_invoked: number;
  inserted: number;
  assets_captured: number;
  not_ambush: number;
  skipped_existing: number;
  errors: number;
  correlation_id: string;
}

function emptyResult(status: ClassifierStatus): ClassifierResult {
  return {
    status,
    is_ambush: false,
    category_id: "",
    ambusher: "",
    grade: "weak",
    confidence: 0,
    usage_type: "",
    assets: "",
    geography: "",
    platform: "",
    reasoning: "",
    provenance: [],
    corroboration: "",
  };
}

function emptyStats(): AmbushDetectStats {
  return {
    scanned: 0,
    skipped_no_property: 0,
    watchlist_matched: 0,
    candidates: 0,
    llm_invoked: 0,
    inserted: 0,
    assets_captured: 0,
    not_ambush: 0,
    skipped_existing: 0,
    errors: 0,
    correlation_id: randomUUID(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasExactKeys(obj: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(obj);
  return (
    keys.length === expected.length &&
    expected.every((key) => Object.prototype.hasOwnProperty.call(obj, key))
  );
}

function clean(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function parseAmbushClassifierResponse(
  text: string,
  categoryIds: ReadonlySet<string>
): ClassifierResult {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return emptyResult("parse_error");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return emptyResult("parse_error");
  }
  if (!isRecord(parsed)) return emptyResult("parse_error");

  const expectedKeys = [
    "is_ambush",
    "category_id",
    "ambusher",
    "grade",
    "confidence",
    "usage_type",
    "assets",
    "geography",
    "platform",
    "reasoning",
    "provenance",
    "corroboration",
  ] as const;
  if (!hasExactKeys(parsed, expectedKeys)) return emptyResult("parse_error");

  const stringKeys = [
    "category_id",
    "ambusher",
    "usage_type",
    "assets",
    "geography",
    "platform",
    "reasoning",
    "corroboration",
  ] as const;
  if (
    typeof parsed.is_ambush !== "boolean" ||
    typeof parsed.grade !== "string" ||
    !GRADES.includes(parsed.grade as AmbushGrade) ||
    typeof parsed.confidence !== "number" ||
    !Number.isFinite(parsed.confidence) ||
    parsed.confidence < 0 ||
    parsed.confidence > 1 ||
    stringKeys.some((key) => typeof parsed[key] !== "string") ||
    !Array.isArray(parsed.provenance)
  ) {
    return emptyResult("parse_error");
  }

  const provenance: AmbushProvenance[] = [];
  for (const entry of parsed.provenance) {
    if (
      !isRecord(entry) ||
      !hasExactKeys(entry, ["channel", "verified", "note"]) ||
      typeof entry.channel !== "string" ||
      typeof entry.verified !== "boolean" ||
      typeof entry.note !== "string"
    ) {
      return emptyResult("parse_error");
    }
    provenance.push({
      channel: clean(entry.channel, 500),
      verified: entry.verified,
      note: clean(entry.note, 1_000),
    });
  }

  const rawCategoryId = parsed.category_id as string;
  const categoryId = categoryIds.has(rawCategoryId) ? rawCategoryId : "";
  const ambusher = clean(parsed.ambusher as string, 280);
  const grade = parsed.grade as AmbushGrade;
  const confidence = parsed.confidence as number;

  if (
    !parsed.is_ambush &&
    (rawCategoryId !== "" || ambusher !== "" || grade !== "weak" || confidence !== 0)
  ) {
    return emptyResult("parse_error");
  }

  return {
    status: "ok",
    is_ambush: parsed.is_ambush,
    category_id: categoryId,
    ambusher,
    grade,
    confidence,
    usage_type: clean(parsed.usage_type as string, 500),
    assets: clean(parsed.assets as string, 1_000),
    geography: clean(parsed.geography as string, 500),
    platform: clean(parsed.platform as string, 500),
    reasoning: clean(parsed.reasoning as string, 3_000),
    provenance,
    corroboration: clean(parsed.corroboration as string, 1_500),
  };
}

function buildUserPrompt(
  item: ItemRow,
  categories: TrackedCategory[],
  knownCompetitors: TrackedWatchlistBrand[]
): string {
  const tracked = categories
    .map(
      (category) =>
        `- category_id: ${category.id}\n  label: ${category.label}\n  property: ${category.property}\n  official: ${category.official}`
    )
    .join("\n");
  const competitors = knownCompetitors
    .map((entry) => {
      const aliases = entry.aliases.length > 0 ? `; aliases: ${entry.aliases.join(", ")}` : "";
      return `- category_id: ${entry.category_id}; brand: ${entry.brand}${aliases}`;
    })
    .join("\n");
  return [
    "ITEM:",
    `headline: ${item.headline}`,
    `ai_summary: ${item.ai_summary ?? ""}`,
    `source_name: ${item.source_name ?? ""}`,
    `published_at: ${item.published_at ?? ""}`,
    "",
    `TRACKED_PROPERTIES (${categories.length}):`,
    tracked || "(none)",
    "",
    `KNOWN_COMPETITORS (${knownCompetitors.length}):`,
    competitors || "(none)",
    "",
    "Emit the verdict object now. Strict JSON only.",
  ].join("\n");
}

function buildMatcher(term: string): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i");
}

function trackedPropertyTerms(category: TrackedCategory): string[] {
  const terms = new Set<string>([category.property]);
  const withoutYear = category.property.replace(/\b(?:19|20)\d{2}\b/g, "").trim();
  if (withoutYear) terms.add(withoutYear);
  if (/\bfifa\b/i.test(category.property)) terms.add("FIFA");
  if (/\bworld\s+cup\b/i.test(category.property)) terms.add("World Cup");
  return [...terms].filter(Boolean);
}

function sameBrandName(left: string, right: string): boolean {
  return left.trim().localeCompare(right.trim(), undefined, { sensitivity: "base" }) === 0;
}

function trackedItemMatch(
  item: ItemRow,
  categories: TrackedCategory[],
  watchlist: TrackedWatchlistBrand[]
): ItemMatch | null {
  const haystack = `${item.headline}\n${item.ai_summary ?? ""}`;
  const propertyCategoryIds = categories
    .filter((category) =>
      trackedPropertyTerms(category).some((term) => buildMatcher(term).test(haystack))
    )
    .map((category) => category.id);
  if (propertyCategoryIds.length > 0) {
    return { kind: "property", categoryIds: propertyCategoryIds };
  }

  const officialCategoryIds = categories
    .filter((category) => buildMatcher(category.official).test(haystack))
    .map((category) => category.id);
  if (officialCategoryIds.length > 0) {
    return { kind: "official", categoryIds: officialCategoryIds };
  }

  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const watchlistCategoryIds = new Set<string>();
  for (const entry of watchlist) {
    const category = categoriesById.get(entry.category_id);
    if (!category || sameBrandName(entry.brand, category.official)) continue;
    const brandMatched = [entry.brand, ...entry.aliases]
      .filter((term) => term.length > 0 && !sameBrandName(term, category.official))
      .some((term) => buildMatcher(term).test(haystack));
    const contextMatched = category.context_terms.some((term) => buildMatcher(term).test(haystack));
    if (brandMatched && contextMatched) watchlistCategoryIds.add(category.id);
  }
  if (watchlistCategoryIds.size > 0) {
    return { kind: "watchlist", categoryIds: [...watchlistCategoryIds] };
  }
  return null;
}

function trackedMatchKind(
  item: ItemRow,
  categories: TrackedCategory[],
  watchlist: TrackedWatchlistBrand[] = []
): MatchKind | null {
  return trackedItemMatch(item, categories, watchlist)?.kind ?? null;
}

function hasTrackedProperty(
  item: ItemRow,
  categories: TrackedCategory[],
  watchlist: TrackedWatchlistBrand[] = []
): boolean {
  return trackedItemMatch(item, categories, watchlist) !== null;
}

async function callClassifier(
  item: ItemRow,
  categories: TrackedCategory[],
  knownCompetitors: TrackedWatchlistBrand[]
): Promise<ClassifierResult> {
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), LLM_TIMEOUT_MS);
  try {
    const response = await claude.messages.create(
      {
        model: MODEL,
        max_tokens: LLM_MAX_TOKENS,
        temperature: LLM_TEMPERATURE,
        system: [
          { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
          { type: "text", text: AMBUSH_CLASSIFIER_VERBATIM_SYSTEM_PROMPT },
          { type: "text", text: AMBUSH_TASK_SCOPING_BLOCK },
        ],
        messages: [
          { role: "user", content: buildUserPrompt(item, categories, knownCompetitors) },
        ],
      },
      { signal: abortController.signal }
    );
    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim();
    return parseAmbushClassifierResponse(text, new Set(categories.map((c) => c.id)));
  } catch (error: unknown) {
    const isAbort =
      abortController.signal.aborted ||
      (error instanceof Error && (error.name === "AbortError" || /abort/i.test(error.message)));
    if (!isAbort) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn("[ambush_detector] llm error:", message);
    }
    return emptyResult(isAbort ? "timeout" : "error");
  } finally {
    clearTimeout(timeoutHandle);
  }
}

async function fetchCategories(
  supa: ServiceClient,
  stats: AmbushDetectStats
): Promise<TrackedCategory[] | null> {
  try {
    const { data, error } = await supa
      .from("ambush_categories")
      .select("id, label, property, official, context_terms");
    if (error) {
      stats.errors++;
      console.warn("[ambush_detector] categories fetch error:", error.message);
      return null;
    }
    return ((data as TrackedCategory[] | null) ?? []).map((category) => ({
      ...category,
      context_terms: Array.isArray(category.context_terms) ? category.context_terms : [],
    }));
  } catch (error: unknown) {
    stats.errors++;
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[ambush_detector] categories fetch threw:", message);
    return null;
  }
}

async function fetchWatchlist(
  supa: ServiceClient,
  stats: AmbushDetectStats
): Promise<TrackedWatchlistBrand[] | null> {
  try {
    const { data, error } = await supa
      .from("ambush_watchlist")
      .select("category_id, brand, aliases")
      .eq("active", true);
    if (error) {
      stats.errors++;
      console.warn("[ambush_detector] watchlist fetch error:", error.message);
      return null;
    }
    return ((data as TrackedWatchlistBrand[] | null) ?? []).map((entry) => ({
      ...entry,
      aliases: Array.isArray(entry.aliases) ? entry.aliases : [],
    }));
  } catch (error: unknown) {
    stats.errors++;
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[ambush_detector] watchlist fetch threw:", message);
    return null;
  }
}

async function fetchExistingItemIds(
  itemIds: string[],
  supa: ServiceClient,
  stats: AmbushDetectStats
): Promise<{ existing: Set<string>; unavailable: Set<string> }> {
  const existing = new Set<string>();
  const unavailable = new Set<string>();
  for (let index = 0; index < itemIds.length; index += ITEM_FETCH_BATCH) {
    const chunk = itemIds.slice(index, index + ITEM_FETCH_BATCH);
    try {
      const { data, error } = await supa
        .from("ambush_signals")
        .select("source_item_id")
        .in("source_item_id", chunk);
      if (error) {
        stats.errors++;
        for (const itemId of chunk) unavailable.add(itemId);
        console.warn(`[ambush_detector] dedup chunk ${index}: ${error.message}`);
        continue;
      }
      for (const row of (data as Array<{ source_item_id: string | null }> | null) ?? []) {
        if (row.source_item_id) existing.add(row.source_item_id);
      }
    } catch (error: unknown) {
      stats.errors++;
      for (const itemId of chunk) unavailable.add(itemId);
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ambush_detector] dedup chunk ${index} threw:`, message);
    }
  }
  return { existing, unavailable };
}

async function fetchItems(
  itemIds: string[],
  supa: ServiceClient,
  stats: AmbushDetectStats
): Promise<ItemRow[]> {
  const byId = new Map<string, ItemRow>();
  for (let index = 0; index < itemIds.length; index += ITEM_FETCH_BATCH) {
    const chunk = itemIds.slice(index, index + ITEM_FETCH_BATCH);
    try {
      const { data, error } = await supa
        .from("items")
        .select("id, url, headline, ai_summary, source_name, published_at")
        .in("id", chunk);
      if (error) {
        stats.errors++;
        console.warn(`[ambush_detector] items fetch chunk ${index}: ${error.message}`);
        continue;
      }
      for (const row of (data as ItemRow[] | null) ?? []) byId.set(row.id, row);
    } catch (error: unknown) {
      stats.errors++;
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ambush_detector] items fetch chunk ${index} threw:`, message);
    }
  }
  return itemIds.flatMap((id) => (byId.has(id) ? [byId.get(id) as ItemRow] : []));
}

async function insertPendingSignal(
  item: ItemRow,
  category: TrackedCategory,
  verdict: ClassifierResult,
  supa: ServiceClient,
  stats: AmbushDetectStats
): Promise<string | null> {
  try {
    const insert = supa.from("ambush_signals").insert({
      slug: null,
      source_item_id: item.id,
      category_id: category.id,
      ambusher: verdict.ambusher,
      official: category.official,
      grade: verdict.grade,
      confidence: verdict.confidence,
      usage_type: verdict.usage_type,
      assets: verdict.assets,
      geography: verdict.geography,
      platform: verdict.platform,
      headline: item.headline,
      summary: item.ai_summary ?? "",
      reasoning: verdict.reasoning,
      provenance: verdict.provenance,
      corroboration: verdict.corroboration,
      calibration: "",
      review_state: "pending",
      sort_order: 1000,
    });
    const { data, error } = await insert.select("id").single();
    if (!error) {
      stats.inserted++;
      return typeof data?.id === "string" ? data.id : null;
    } else if (error.code === "23505") {
      stats.skipped_existing++;
    } else {
      stats.errors++;
      console.warn("[ambush_detector] signal insert error:", error.message);
    }
  } catch (error: unknown) {
    stats.errors++;
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[ambush_detector] signal insert threw:", message);
  }
  return null;
}

async function writeBatchAuditLog(
  supa: ServiceClient,
  itemCount: number,
  stats: AmbushDetectStats,
  durationMs: number
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "ambush_detector",
      tool: "detect_ambush_signals",
      args: {
        correlation_id: stats.correlation_id,
        item_count: itemCount,
        scanned: stats.scanned,
        skipped_no_property: stats.skipped_no_property,
        watchlist_matched: stats.watchlist_matched,
        candidates: stats.candidates,
        llm_invoked: stats.llm_invoked,
        inserted: stats.inserted,
        assets_captured: stats.assets_captured,
        not_ambush: stats.not_ambush,
        skipped_existing: stats.skipped_existing,
        errors: stats.errors,
        duration_ms: durationMs,
      },
      security_flags: [],
    });
    if (error) console.warn("[ambush_detector] audit_log insert error:", error.message);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[ambush_detector] audit_log insert threw:", message);
  }
}

export async function detectAmbushSignals(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<AmbushDetectStats> {
  const started = Date.now();
  const stats = emptyStats();
  const uniqueItemIds = [...new Set(itemIds.filter(Boolean))];

  const [categories, fetchedWatchlist] = await Promise.all([
    fetchCategories(supa, stats),
    fetchWatchlist(supa, stats),
  ]);
  if (categories === null || categories.length === 0 || uniqueItemIds.length === 0) {
    await writeBatchAuditLog(supa, uniqueItemIds.length, stats, Date.now() - started);
    return stats;
  }
  const watchlist = fetchedWatchlist ?? [];

  const [{ existing, unavailable }, items] = await Promise.all([
    fetchExistingItemIds(uniqueItemIds, supa, stats),
    fetchItems(uniqueItemIds, supa, stats),
  ]);

  const propertyCandidates: Candidate[] = [];
  const officialOnlyCandidates: Candidate[] = [];
  const watchlistCandidates: Candidate[] = [];
  for (const item of items) {
    stats.scanned++;
    if (unavailable.has(item.id)) {
      continue;
    }
    if (existing.has(item.id)) {
      stats.skipped_existing++;
      continue;
    }
    const match = trackedItemMatch(item, categories, watchlist);
    if (match === null) {
      stats.skipped_no_property++;
      continue;
    }
    stats.candidates++;
    const candidate = { item, categoryIds: match.categoryIds };
    if (match.kind === "property") {
      propertyCandidates.push(candidate);
    } else if (match.kind === "official") {
      officialOnlyCandidates.push(candidate);
    } else {
      stats.watchlist_matched++;
      watchlistCandidates.push(candidate);
    }
  }

  // Property-derived matches get the bounded classifier budget first. The
  // Lower-signal candidates may use only capacity left after direct property
  // and official-name matches. This keeps the bounded budget deterministic.
  const candidates = [...propertyCandidates, ...officialOnlyCandidates, ...watchlistCandidates];
  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  const watchlistByCategory = new Map<string, TrackedWatchlistBrand[]>();
  for (const entry of watchlist) {
    const category = categoriesById.get(entry.category_id);
    if (!category || sameBrandName(entry.brand, category.official)) continue;
    const current = watchlistByCategory.get(entry.category_id) ?? [];
    current.push(entry);
    watchlistByCategory.set(entry.category_id, current);
  }
  const selectedCandidates = candidates.slice(0, MAX_PER_RUN);
  for (let index = 0; index < selectedCandidates.length; index += CLASSIFIER_CONCURRENCY) {
    const batch = selectedCandidates.slice(index, index + CLASSIFIER_CONCURRENCY);
    await Promise.all(
      batch.map(async ({ item, categoryIds }) => {
        stats.llm_invoked++;
        const knownCompetitors = categoryIds.flatMap(
          (categoryId) => watchlistByCategory.get(categoryId) ?? []
        );
        const verdict = await callClassifier(item, categories, knownCompetitors);
        if (verdict.status !== "ok") {
          stats.errors++;
          return;
        }
        if (!verdict.is_ambush) {
          stats.not_ambush++;
          return;
        }
        const category = categoriesById.get(verdict.category_id);
        if (!category || verdict.ambusher.length === 0) {
          stats.errors++;
          return;
        }
        if (
          verdict.ambusher.localeCompare(category.official, undefined, {
            sensitivity: "base",
          }) === 0
        ) {
          stats.not_ambush++;
          return;
        }
        const signalId = await insertPendingSignal(item, category, verdict, supa, stats);
        if (signalId && item.url) {
          const capture = await captureSignalAssets(signalId, item.url, supa);
          stats.assets_captured += capture.captured;
        }
      })
    );
  }

  await writeBatchAuditLog(supa, uniqueItemIds.length, stats, Date.now() - started);
  return stats;
}

export const ambushDetectorTestHooks = {
  hasTrackedProperty,
  trackedMatchKind,
  parseAmbushClassifierResponse,
};
