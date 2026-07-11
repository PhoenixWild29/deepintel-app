import { XMLParser } from "fast-xml-parser";
import type { RawItem, SourceCategory } from "@/types";

export const DEFAULT_SOURCE_CONTACT_EMAIL = "sshamber01@gmail.com";
export function buildSourceUserAgent(contact = process.env.SOURCE_CONTACT_EMAIL): string {
  const candidate = contact?.trim() || DEFAULT_SOURCE_CONTACT_EMAIL;
  const safeContact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)
    ? candidate
    : DEFAULT_SOURCE_CONTACT_EMAIL;
  return `DeepIntel/0.1 (SportsBiz research; ${safeContact})`;
}
export const SOURCE_UA = buildSourceUserAgent();
export const SOURCE_TIMEOUT_MS = 10_000;
export const POLITE_DELAY_MS = 250;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
});

export interface GenericFeedItem {
  title?: string;
  link?: string | { "@href"?: string; "#text"?: string };
  pubDate?: string;
  published?: string;
  updated?: string;
  description?: string;
  summary?: string;
  content?: string;
  "content:encoded"?: string;
  "dc:date"?: string;
  "itunes:summary"?: string;
  guid?: string | { "#text"?: string; "@isPermaLink"?: string };
}

export interface Classification {
  category: SourceCategory;
  tags: string[];
}

export function isTimeoutError(e: unknown): boolean {
  return (
    e instanceof Error &&
    (e.name === "TimeoutError" || e.name === "AbortError" || /abort|timeout/i.test(e.message))
  );
}

export async function fetchText(url: string, source: string): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": SOURCE_UA },
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    });
  } catch (e: unknown) {
    if (isTimeoutError(e)) {
      console.warn(`[${source}] ${url}: timeout after ${SOURCE_TIMEOUT_MS}ms`);
      return null;
    }
    throw e;
  }

  if (!res.ok) {
    console.warn(`[${source}] ${url}: HTTP ${res.status}`);
    return null;
  }
  return res.text();
}

export function parseFeedItems(xml: string, source: string): GenericFeedItem[] {
  let parsed: unknown;
  try {
    parsed = parser.parse(xml);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[${source}] malformed feed:`, msg);
    return [];
  }

  const root = parsed as {
    rss?: { channel?: { item?: GenericFeedItem | GenericFeedItem[] } };
    feed?: { entry?: GenericFeedItem | GenericFeedItem[] };
  };
  const raw = root?.rss?.channel?.item ?? root?.feed?.entry ?? [];
  if (Array.isArray(raw)) return raw;
  return raw ? [raw] : [];
}

export function cleanText(value: unknown, max = 1500): string {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x?[0-9a-f]+;/gi, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function itemLink(item: GenericFeedItem): string {
  if (typeof item.link === "string") return item.link;
  if (item.link && typeof item.link === "object") {
    return item.link["@href"] ?? item.link["#text"] ?? "";
  }
  return "";
}

export function itemGuid(item: GenericFeedItem): string {
  if (typeof item.guid === "string") return item.guid;
  if (item.guid && typeof item.guid === "object") return item.guid["#text"] ?? "";
  return "";
}

export function itemSummary(item: GenericFeedItem): string {
  return cleanText(
    item.description ?? item["itunes:summary"] ?? item.summary ?? item.content ?? item["content:encoded"] ?? ""
  );
}

export function itemDate(item: GenericFeedItem, fallbackMs = Date.now()): string {
  const raw = item.pubDate ?? item.published ?? item.updated ?? item["dc:date"];
  const d = new Date(raw || fallbackMs);
  return Number.isNaN(d.getTime()) ? new Date(fallbackMs).toISOString() : d.toISOString();
}

const DEAL_KEYWORDS = [
  "sponsor",
  "sponsorship",
  "partnership",
  "official partner",
  "naming rights",
  "jersey patch",
  "rights deal",
  "activation",
  "renews",
  "renewal",
  "extends",
  "extension",
];

const ATHLETE_KEYWORDS = ["nil", "endorsement", "athlete", "player ambassador", "college athlete"];

const INVESTMENT_KEYWORDS = [
  "funding",
  "raises",
  "raised",
  "series ",
  "seed round",
  "investment",
  "invests",
  "acquires",
  "acquisition",
  "merger",
  "private equity",
  "valuation",
  "venture",
  "ventures",
];

const PROPERTY_KEYWORDS = [
  "media rights",
  "broadcast rights",
  "world cup",
  "league",
  "team",
  "franchise",
  "stadium",
  "arena",
  "venue",
  "attendance",
  "expansion",
];

const COMPETITOR_KEYWORDS = [
  "genius sports",
  "relo metrics",
  "kantar sport",
  "hookit",
  "gumgum",
  "twelvelabs",
  "twelve labs",
];

function hasAny(haystack: string, needles: string[]): boolean {
  return needles.some((needle) => haystack.includes(needle));
}

export function classifySportsBusinessItem(headline: string, summary: string): Classification {
  const haystack = `${headline} ${summary}`.toLowerCase();
  const tags: string[] = [];

  if (hasAny(haystack, COMPETITOR_KEYWORDS)) tags.push("competitor");

  if (hasAny(haystack, DEAL_KEYWORDS)) {
    if (haystack.includes("sponsor")) tags.push("sponsorship");
    if (haystack.includes("partner")) tags.push("partnership");
    if (haystack.includes("naming rights")) tags.push("naming-rights");
    return { category: "deals", tags: ["deals", ...tags].slice(0, 6) };
  }

  if (hasAny(haystack, INVESTMENT_KEYWORDS)) {
    if (/\bseries\s+[a-e]\b/.test(haystack)) tags.push("series");
    if (haystack.includes("acqui") || haystack.includes("merger")) tags.push("m&a");
    return { category: "investment", tags: ["investment", ...tags].slice(0, 6) };
  }

  if (hasAny(haystack, ATHLETE_KEYWORDS)) {
    if (haystack.includes("nil")) tags.push("nil");
    if (haystack.includes("endorsement")) tags.push("endorsement");
    return { category: "athlete", tags: ["athlete", ...tags].slice(0, 6) };
  }

  if (hasAny(haystack, PROPERTY_KEYWORDS)) {
    return { category: "property", tags: ["property", ...tags].slice(0, 6) };
  }

  if (tags.includes("competitor")) return { category: "competitor", tags };
  return { category: "news", tags: [] };
}

export function dedupeItems(items: RawItem[]): RawItem[] {
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const out: RawItem[] = [];
  for (const item of items) {
    if (seenIds.has(item.external_id)) continue;
    const urlKey = item.url.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
    if (urlKey && seenUrls.has(urlKey)) continue;
    seenIds.add(item.external_id);
    if (urlKey) seenUrls.add(urlKey);
    out.push(item);
  }
  return out;
}

export function delay(ms = POLITE_DELAY_MS): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
