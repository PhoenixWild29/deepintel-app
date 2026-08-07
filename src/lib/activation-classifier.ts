// Activation & Ambush Intelligence v1.
//
// Runs after item upsert and sponsorship resolution. It is intentionally
// queue-only: classification writes review_pending activation_signals rows and
// never promotes canonical sponsorship_activations or sponsorships.

import { randomUUID } from "node:crypto";
import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import { getServiceClient } from "./supabase";
import type { ActivationSignalAssetKind } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

const ITEM_FETCH_BATCH = 50;
const LLM_TIMEOUT_MS = 20_000;
const LLM_MAX_TOKENS = 220;
const LLM_TEMPERATURE = 0;

const ASSET_KINDS: ActivationSignalAssetKind[] = [
  "commercial_collateral",
  "in_store_promotion",
  "outdoor_advertising",
  "broadcast_spot",
  "digital_campaign",
  "athlete_ambassador",
  "event_presence",
  "other",
];

const ACTIVATION_KEYWORDS: Record<ActivationSignalAssetKind, string[]> = {
  commercial_collateral: [
    "commercial collateral",
    "marketing collateral",
    "sales collateral",
    "promotional collateral",
    "point-of-sale",
    "pos display",
  ],
  in_store_promotion: [
    "in-store",
    "in store",
    "retail promotion",
    "store display",
    "shelf display",
    "shopper marketing",
    "pop-up shop",
  ],
  outdoor_advertising: [
    "billboard",
    "outdoor advertising",
    "outdoor ad",
    "out-of-home",
    "ooh",
    "transit wrap",
    "bus shelter",
  ],
  broadcast_spot: [
    "tv spot",
    "television spot",
    "broadcast spot",
    "broadcast ad",
    "commercial spot",
    "aired a commercial",
  ],
  digital_campaign: [
    "digital campaign",
    "social campaign",
    "online campaign",
    "hashtag campaign",
    "tiktok campaign",
    "instagram campaign",
    "youtube campaign",
  ],
  athlete_ambassador: [
    "athlete ambassador",
    "brand ambassador",
    "player ambassador",
    "campaign featuring",
    "endorsement campaign",
    "spokesperson",
  ],
  event_presence: [
    "fan zone",
    "fan village",
    "on-site activation",
    "onsite activation",
    "event presence",
    "experiential activation",
    "activation booth",
    "hospitality tent",
    "tailgate activation",
  ],
  other: [],
};

const ACTIVATION_TASK_BLOCK = `Activation asset-kind classification task.

You classify ONE activation signal into exactly one asset_kind from:
commercial_collateral, in_store_promotion, outdoor_advertising, broadcast_spot, digital_campaign, athlete_ambassador, event_presence, other.

Return strict JSON only:
{ "asset_kind": "<one allowed value>", "confidence": 0..1, "rationale": "<short phrase from the item>" }

Do not decide brand/property identity. Do not infer sponsorship intent. If the item is activation-shaped but the channel is unclear, return "other".`;

interface ItemRow {
  id: string;
  headline: string;
  raw_summary: string | null;
  ai_summary: string | null;
  source: string | null;
  source_name: string | null;
  url: string | null;
  published_at: string | null;
}

interface BrandRow {
  id: string;
  canonical_name: string;
  aliases: string[] | null;
}

interface PropertyRow {
  id: string;
  canonical_name: string;
  aliases: string[] | null;
}

interface SponsorshipRow {
  id: string;
  brand_id: string;
  property_id: string;
  status: "active" | "rumored" | string;
  created_at: string | null;
}

interface EntityMatch<T extends BrandRow | PropertyRow> {
  row: T;
  matchText: string;
  confidence: number;
}

interface ActivationCandidate {
  item: ItemRow;
  brand: BrandRow;
  property: PropertyRow;
  assetKind: ActivationSignalAssetKind;
  confidence: number;
  usedLlm: boolean;
}

interface PendingActivationInsert {
  property_id: string;
  brand_id: string;
  sponsorship_id: string | null;
  asset_kind: ActivationSignalAssetKind;
  headline: string;
  summary: string;
  source_item_id: string;
  source_url: string;
  source_label: string;
  source_accessed_at: string;
  observed_at: string | null;
  status: "review_pending";
  confidence: number;
  classifier_used_llm: boolean;
  correlation_id: string;
}

export interface ActivationClassifierStats {
  scanned: number;
  skipped_existing: number;
  skipped_missing_entity: number;
  skipped_no_activation_keywords: number;
  queued_pending: number;
  llm_invoked: number;
  errors: number;
  correlation_id: string;
}

function emptyStats(correlationId = randomUUID()): ActivationClassifierStats {
  return {
    scanned: 0,
    skipped_existing: 0,
    skipped_missing_entity: 0,
    skipped_no_activation_keywords: 0,
    queued_pending: 0,
    llm_invoked: 0,
    errors: 0,
    correlation_id: correlationId,
  };
}

function buildMatcher(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i");
}

function matchEntity<T extends BrandRow | PropertyRow>(
  haystack: string,
  rows: T[]
): EntityMatch<T> | null {
  const hits: EntityMatch<T>[] = [];
  for (const row of rows) {
    if (buildMatcher(row.canonical_name).test(haystack)) {
      hits.push({ row, matchText: row.canonical_name, confidence: 1 });
      continue;
    }
    for (const alias of row.aliases ?? []) {
      if (buildMatcher(alias).test(haystack)) {
        hits.push({ row, matchText: alias, confidence: 0.9 });
        break;
      }
    }
  }
  hits.sort((a, b) => b.confidence - a.confidence || b.matchText.length - a.matchText.length);
  return hits[0] ?? null;
}

// Shared deterministic entity-resolution primitive. Ambush rights assessment
// reuses the same canonical-name/alias matcher but refuses an equal-strength
// ambiguity instead of guessing between canonical rows.
export function matchCanonicalEntity<T extends BrandRow | PropertyRow>(
  haystack: string,
  rows: T[]
): EntityMatch<T> | null {
  const matches = rows.flatMap((row) => {
    const match = matchEntity(haystack, [row]);
    return match ? [match] : [];
  });
  matches.sort((a, b) => b.confidence - a.confidence || b.matchText.length - a.matchText.length);
  if (matches[1]
    && matches[0].confidence === matches[1].confidence
    && matches[0].matchText.length === matches[1].matchText.length) return null;
  return matches[0] ?? null;
}

function normalizeText(value: unknown): string {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return value.slice(0, max - 1).trimEnd();
}

function itemText(item: ItemRow): string {
  return [item.headline, item.ai_summary, item.raw_summary].map(normalizeText).join("\n");
}

function sourceLabel(item: ItemRow): string {
  return normalizeText(item.source_name || item.source || "Source") || "Source";
}

function sourceUrl(item: ItemRow): string {
  return normalizeText(item.url) || `item:${item.id}`;
}

function observedDate(item: ItemRow): string | null {
  if (!item.published_at) return null;
  const d = new Date(item.published_at);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function summarize(item: ItemRow): string {
  const summary = normalizeText(item.ai_summary || item.raw_summary || item.headline);
  return truncate(summary || item.headline, 500);
}

function activationHits(haystack: string): ActivationSignalAssetKind[] {
  const lower = haystack.toLowerCase();
  return ASSET_KINDS.filter((kind) =>
    ACTIVATION_KEYWORDS[kind].some((keyword) => lower.includes(keyword))
  );
}

function fallbackAssetKind(kinds: ActivationSignalAssetKind[]): ActivationSignalAssetKind {
  return kinds[0] ?? "other";
}

function activationKey(row: {
  source_item_id: string | null;
  property_id: string;
  brand_id: string;
  asset_kind: string;
}): string {
  return `${row.source_item_id ?? ""}:${row.property_id}:${row.brand_id}:${row.asset_kind}`;
}

function pairKey(brandId: string, propertyId: string): string {
  return `${brandId}:${propertyId}`;
}

function clampConfidence(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0.5;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return Math.round(v * 100) / 100;
}

function parseAssetLlmResponse(text: string): {
  status: "ok" | "parse_error";
  assetKind: ActivationSignalAssetKind;
  confidence: number;
} {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) {
    return { status: "parse_error", assetKind: "other", confidence: 0.45 };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { status: "parse_error", assetKind: "other", confidence: 0.45 };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { status: "parse_error", assetKind: "other", confidence: 0.45 };
  }
  const obj = parsed as Record<string, unknown>;
  if (!["asset_kind", "confidence", "rationale"].every((k) => k in obj)) {
    return { status: "parse_error", assetKind: "other", confidence: 0.45 };
  }
  if (
    typeof obj.asset_kind !== "string" ||
    !ASSET_KINDS.includes(obj.asset_kind as ActivationSignalAssetKind)
  ) {
    return { status: "parse_error", assetKind: "other", confidence: 0.45 };
  }
  if (typeof obj.confidence !== "number") {
    return { status: "parse_error", assetKind: "other", confidence: 0.45 };
  }
  return {
    status: "ok",
    assetKind: obj.asset_kind as ActivationSignalAssetKind,
    confidence: clampConfidence(obj.confidence),
  };
}

async function callAssetKindLlm(
  item: ItemRow,
  candidates: ActivationSignalAssetKind[]
): Promise<{ status: "ok" | "timeout" | "parse_error" | "error"; assetKind: ActivationSignalAssetKind; confidence: number }> {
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
          { type: "text", text: ACTIVATION_TASK_BLOCK },
        ],
        messages: [
          {
            role: "user",
            content: [
              `headline: ${item.headline}`,
              `summary: ${item.ai_summary ?? item.raw_summary ?? ""}`,
              `candidate_asset_kinds: ${candidates.join(", ")}`,
              "Classify the asset_kind now. Strict JSON only.",
            ].join("\n"),
          },
        ],
      },
      { signal: abortController.signal }
    );
    clearTimeout(timeoutHandle);
    const text = response.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
    const parsed = parseAssetLlmResponse(text);
    return parsed.status === "ok"
      ? { status: "ok", assetKind: parsed.assetKind, confidence: parsed.confidence }
      : { status: "parse_error", assetKind: "other", confidence: 0.45 };
  } catch (e: unknown) {
    clearTimeout(timeoutHandle);
    const isAbort =
      (e instanceof Error && (e.name === "AbortError" || /abort/i.test(e.message))) ||
      abortController.signal.aborted;
    if (!isAbort) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[activation_classifier] llm error:", msg);
    }
    return { status: isAbort ? "timeout" : "error", assetKind: "other", confidence: 0.45 };
  }
}

async function fetchExistingKeys(
  itemIds: string[],
  supa: ServiceClient
): Promise<Set<string>> {
  const keys = new Set<string>();
  for (let i = 0; i < itemIds.length; i += ITEM_FETCH_BATCH) {
    const chunk = itemIds.slice(i, i + ITEM_FETCH_BATCH);
    const { data, error } = await supa
      .from("activation_signals")
      .select("source_item_id, property_id, brand_id, asset_kind")
      .in("source_item_id", chunk)
      .eq("is_deleted", false);
    if (error) {
      console.warn("[activation_classifier] existing activation check:", error.message);
      continue;
    }
    for (const row of (data as Array<{
      source_item_id: string | null;
      property_id: string;
      brand_id: string;
      asset_kind: string;
    }> | null) ?? []) {
      keys.add(activationKey(row));
    }
  }
  return keys;
}

async function fetchItems(itemIds: string[], supa: ServiceClient): Promise<ItemRow[]> {
  const rows: ItemRow[] = [];
  for (let i = 0; i < itemIds.length; i += ITEM_FETCH_BATCH) {
    const chunk = itemIds.slice(i, i + ITEM_FETCH_BATCH);
    const { data, error } = await supa
      .from("items")
      .select("id, headline, raw_summary, ai_summary, source, source_name, url, published_at")
      .in("id", chunk);
    if (error) {
      console.warn(`[activation_classifier] items fetch chunk ${i}: ${error.message}`);
      continue;
    }
    rows.push(...((data as ItemRow[] | null) ?? []));
  }
  return rows;
}

async function fetchBrandsAndProperties(
  supa: ServiceClient
): Promise<{ brands: BrandRow[]; properties: PropertyRow[]; ok: boolean }> {
  const [brandRes, propertyRes] = await Promise.all([
    supa.from("brands").select("id, canonical_name, aliases").eq("is_deleted", false),
    supa.from("properties").select("id, canonical_name, aliases").eq("is_deleted", false),
  ]);
  if (brandRes.error) {
    console.warn("[activation_classifier] brands fetch error:", brandRes.error.message);
    return { brands: [], properties: [], ok: false };
  }
  if (propertyRes.error) {
    console.warn("[activation_classifier] properties fetch error:", propertyRes.error.message);
    return { brands: [], properties: [], ok: false };
  }
  return {
    brands: (brandRes.data as BrandRow[] | null) ?? [],
    properties: (propertyRes.data as PropertyRow[] | null) ?? [],
    ok: true,
  };
}

async function fetchSponsorshipsForPairs(
  candidates: ActivationCandidate[],
  supa: ServiceClient
): Promise<Map<string, SponsorshipRow>> {
  const brandIds = Array.from(new Set(candidates.map((c) => c.brand.id)));
  const propertyIds = Array.from(new Set(candidates.map((c) => c.property.id)));
  const map = new Map<string, SponsorshipRow>();
  if (brandIds.length === 0 || propertyIds.length === 0) return map;

  const { data, error } = await supa
    .from("sponsorships")
    .select("id, brand_id, property_id, status, created_at")
    .in("brand_id", brandIds)
    .in("property_id", propertyIds)
    .in("status", ["active", "rumored"])
    .eq("is_deleted", false);
  if (error) {
    console.warn("[activation_classifier] sponsorship lookup error:", error.message);
    return map;
  }

  const rows = ((data as SponsorshipRow[] | null) ?? []).sort((a, b) => {
    const statusRank = (s: SponsorshipRow) => (s.status === "active" ? 0 : 1);
    return (
      statusRank(a) - statusRank(b) ||
      new Date(b.created_at ?? 0).getTime() - new Date(a.created_at ?? 0).getTime()
    );
  });
  for (const row of rows) {
    const key = pairKey(row.brand_id, row.property_id);
    if (!map.has(key)) map.set(key, row);
  }
  return map;
}

async function insertPendingRows(
  rows: PendingActivationInsert[],
  supa: ServiceClient
): Promise<{ inserted: number; errors: number }> {
  if (rows.length === 0) return { inserted: 0, errors: 0 };
  const { error } = await supa.from("activation_signals").insert(rows);
  if (!error) return { inserted: rows.length, errors: 0 };

  console.warn("[activation_classifier] batch insert error:", error.message);
  let inserted = 0;
  let errors = 0;
  for (const row of rows) {
    const { error: rowError } = await supa.from("activation_signals").insert(row);
    if (!rowError) {
      inserted++;
      continue;
    }
    if (rowError.code !== "23505") {
      errors++;
      console.warn("[activation_classifier] row insert error:", rowError.message);
    }
  }
  return { inserted, errors };
}

async function writeBatchAuditLog(
  supa: ServiceClient,
  stats: ActivationClassifierStats,
  itemIds: string[],
  durationMs: number
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "activation_classifier",
      tool: "classifyActivationSignals",
      args: {
        correlation_id: stats.correlation_id,
        item_count: itemIds.length,
        scanned: stats.scanned,
        skipped_existing: stats.skipped_existing,
        skipped_missing_entity: stats.skipped_missing_entity,
        skipped_no_activation_keywords: stats.skipped_no_activation_keywords,
        queued_pending: stats.queued_pending,
        llm_invoked: stats.llm_invoked,
        errors: stats.errors,
        duration_ms: durationMs,
      },
      security_flags: [],
    });
    if (error) console.warn("[activation_classifier] audit_log insert error:", error.message);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[activation_classifier] audit_log insert threw:", msg);
  }
}

export async function classifyActivationSignals(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<ActivationClassifierStats> {
  const started = Date.now();
  const stats = emptyStats();
  if (itemIds.length === 0) return stats;

  const existingKeys = await fetchExistingKeys(itemIds, supa);
  const [items, entities] = await Promise.all([
    fetchItems(itemIds, supa),
    fetchBrandsAndProperties(supa),
  ]);
  if (!entities.ok) {
    stats.errors++;
    await writeBatchAuditLog(supa, stats, itemIds, Date.now() - started);
    return stats;
  }

  const candidates: ActivationCandidate[] = [];
  for (const item of items) {
    stats.scanned++;
    const text = itemText(item);
    const kinds = activationHits(text);
    if (kinds.length === 0) {
      stats.skipped_no_activation_keywords++;
      continue;
    }

    const brand = matchEntity(text, entities.brands);
    const property = matchEntity(text, entities.properties);
    if (!brand || !property) {
      stats.skipped_missing_entity++;
      continue;
    }

    let assetKind = fallbackAssetKind(kinds);
    let confidence = kinds.length === 1 ? 0.82 : 0.6;
    let usedLlm = false;
    if (kinds.length > 1) {
      stats.llm_invoked++;
      usedLlm = true;
      const llm = await callAssetKindLlm(item, kinds);
      assetKind = llm.assetKind;
      confidence = llm.confidence;
      if (llm.status !== "ok") stats.errors++;
    }

    const key = activationKey({
      source_item_id: item.id,
      property_id: property.row.id,
      brand_id: brand.row.id,
      asset_kind: assetKind,
    });
    if (existingKeys.has(key)) {
      stats.skipped_existing++;
      continue;
    }
    existingKeys.add(key);

    candidates.push({
      item,
      brand: brand.row,
      property: property.row,
      assetKind,
      confidence: clampConfidence(confidence),
      usedLlm,
    });
  }

  const sponsorships = await fetchSponsorshipsForPairs(candidates, supa);
  const now = new Date().toISOString();
  const rows = candidates.map((candidate): PendingActivationInsert => {
    const sponsorship = sponsorships.get(pairKey(candidate.brand.id, candidate.property.id));
    return {
      property_id: candidate.property.id,
      brand_id: candidate.brand.id,
      sponsorship_id: sponsorship?.id ?? null,
      asset_kind: candidate.assetKind,
      headline: truncate(normalizeText(candidate.item.headline), 300),
      summary: summarize(candidate.item),
      source_item_id: candidate.item.id,
      source_url: sourceUrl(candidate.item),
      source_label: sourceLabel(candidate.item),
      source_accessed_at: now,
      observed_at: observedDate(candidate.item),
      status: "review_pending",
      confidence: candidate.confidence,
      classifier_used_llm: candidate.usedLlm,
      correlation_id: stats.correlation_id,
    };
  });

  const insertResult = await insertPendingRows(rows, supa);
  stats.queued_pending += insertResult.inserted;
  stats.errors += insertResult.errors;

  await writeBatchAuditLog(supa, stats, itemIds, Date.now() - started);
  return stats;
}

export const activationClassifierTestHooks = {
  activationHits,
  activationKey,
  matchEntity,
  parseAssetLlmResponse,
};
