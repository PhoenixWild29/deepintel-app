import { createHash } from "node:crypto";
import type { RawItem, SourceCategory } from "@/types";
import { fetchHtmlRespectingRobots } from "./html-index-source";
import {
  dedupeItems,
  itemLink,
  parseFeedItems,
} from "./sports-source-utils";

const SOURCE = "focus_area_news";
const FOCUS_TAGS = ["charlotte-market", "focus-area:charlotte-market"];

const ENDPOINTS = {
  hornets: "https://www.nba.com/hornets/news",
  charlotteFc: "https://www.charlottefootballclub.com/news",
  knights: "https://www.milb.com/charlotte-knights/news",
  speedway: "https://www.charlottemotorspeedway.com/media/news/",
  panthers: "https://www.panthers.com/rss/news",
  checkers: "https://charlottecheckers.com/news/checkers-news?format=feed&type=rss",
} as const;

type Match = { category: SourceCategory; tags: string[] };
type Candidate = {
  headline: string;
  url: string;
  publishedAt: string;
  sourceName: string;
};
type PublicFetcher = (url: string, source: string) => Promise<string | null>;

const NAMED_QUERIES: ReadonlyArray<{ name: string; tag: string }> = [
  { name: "Carolina Panthers", tag: "panthers" },
  { name: "Charlotte Hornets", tag: "hornets" },
  { name: "Charlotte Knights", tag: "knights" },
  { name: "Charlotte Checkers", tag: "checkers" },
  { name: "Charlotte FC", tag: "charlotte-fc" },
  { name: "Charlotte Motor Speedway", tag: "charlotte-motor-speedway" },
];

function clean(value: unknown): string {
  return String(value ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x?[0-9a-f]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function absoluteUrl(value: string, base: string): string | null {
  try {
    const url = new URL(value, base);
    if (url.origin !== new URL(base).origin) return null;
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

function validDate(value: unknown): string | null {
  const date = new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function namedDate(day: string, month: string, year: string): string | null {
  const months = ["january", "february", "march", "april", "may", "june", "july",
    "august", "september", "october", "november", "december"];
  const monthIndex = months.indexOf(month.toLowerCase());
  if (monthIndex < 0) return null;
  return validDate(new Date(Date.UTC(+year, monthIndex, +day)).toISOString());
}

export function matchCharlotteHeadline(headline: string): Match | null {
  const normalized = headline.toLowerCase();
  const commercial = /\b(?:sponsorship|partnership)\b/i.test(headline);
  for (const query of NAMED_QUERIES) {
    if (commercial && normalized.includes(query.name.toLowerCase())) {
      return { category: "deals", tags: [query.tag] };
    }
  }
  if (/\bsponsorship\b/i.test(headline)) {
    if (/queens university of charlotte|queens royals/i.test(headline)) return { category: "property", tags: ["queens"] };
    if (/davidson college|davidson wildcats/i.test(headline)) return { category: "property", tags: ["davidson"] };
    if (/unc charlotte|charlotte 49ers/i.test(headline)) return { category: "property", tags: ["unc-charlotte"] };
  }
  if (/charlotte/i.test(headline) && /\b(?:venue|arena|stadium)\b/i.test(headline)
    && (/\bsponsorship\b/i.test(headline) || /sports business/i.test(headline))) {
    return { category: "property", tags: ["charlotte", "venues"] };
  }
  return null;
}

function toItem(candidate: Candidate): RawItem | null {
  const match = matchCharlotteHeadline(candidate.headline);
  const publishedAt = validDate(candidate.publishedAt);
  if (!match || !publishedAt) return null;
  const hash = createHash("sha256").update(candidate.url).digest("hex").slice(0, 24);
  return {
    external_id: `charlotte_direct:${hash}`,
    source: SOURCE,
    source_category: match.category,
    source_name: candidate.sourceName,
    url: candidate.url,
    headline: candidate.headline,
    raw_summary: candidate.headline,
    published_at: publishedAt,
    tags: [...match.tags, ...FOCUS_TAGS],
  };
}

export function parseHornetsIndex(html: string): RawItem[] {
  const json = html.match(/<script[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!json) return [];
  const candidates: Candidate[] = [];
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object") return;
    const row = value as Record<string, unknown>;
    if (row.type === "article" && typeof row.title === "string"
      && typeof row.permalink === "string" && row.permalink.includes("/hornets/news/")) {
      const url = absoluteUrl(row.permalink, ENDPOINTS.hornets);
      const publishedAt = typeof row.date === "string" ? validDate(row.date) : null;
      if (url && publishedAt) candidates.push({ headline: clean(row.title), url, publishedAt, sourceName: "Charlotte Hornets" });
    }
    Object.values(row).forEach(visit);
  };
  try { visit(JSON.parse(json)); } catch { return []; }
  return dedupeItems(candidates.map(toItem).filter((item): item is RawItem => item !== null));
}

export function parseCharlotteFcIndex(html: string): RawItem[] {
  const candidates: Candidate[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"']*\/news\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const fullText = clean(match[2]);
    const date = fullText.match(/\b(\d{2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})$/i);
    if (!date) continue;
    const url = absoluteUrl(match[1], ENDPOINTS.charlotteFc);
    const publishedAt = namedDate(date[1], date[2], date[3]);
    if (url && publishedAt) candidates.push({ headline: fullText.slice(0, date.index).trim(), url, publishedAt, sourceName: "Charlotte FC" });
  }
  return dedupeItems(candidates.map(toItem).filter((item): item is RawItem => item !== null));
}

export function parseKnightsIndex(html: string): RawItem[] {
  const candidates: Candidate[] = [];
  for (const match of html.matchAll(/<article\b([^>]*)>([\s\S]*?)<\/article>/gi)) {
    if (!/class=["'][^"']*\barticle-item\b/i.test(match[1])) continue;
    const slug = match[1].match(/data-content-id=["']([^"']+)["']/i)?.[1];
    const headline = clean(match[2].match(/class=["'][^"']*article-item__headline[^"']*["'][^>]*>([\s\S]*?)<\//i)?.[1]);
    const publishedAt = validDate(match[2].match(/class=["'][^"']*article-item__contributor-date[^"']*["'][^>]*data-date=["']([^"']+)/i)?.[1]);
    const url = slug ? absoluteUrl(`/charlotte-knights/news/${slug}`, ENDPOINTS.knights) : null;
    if (headline && url && publishedAt) candidates.push({ headline, url, publishedAt, sourceName: "Charlotte Knights" });
  }
  return dedupeItems(candidates.map(toItem).filter((item): item is RawItem => item !== null));
}

export function parseSpeedwayIndex(html: string): RawItem[] {
  const candidates: Candidate[] = [];
  for (const match of html.matchAll(/<li\b[^>]*>[\s\S]*?<div\b[^>]*class=["']date["'][^>]*>(\d{2})\/(\d{2})\/(\d{2})<\/div>[\s\S]*?<div\b[^>]*class=["']headline["'][^>]*>\s*<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = absoluteUrl(match[4], ENDPOINTS.speedway);
    const publishedAt = validDate(new Date(Date.UTC(2000 + +match[3], +match[1] - 1, +match[2])).toISOString());
    if (url && publishedAt) candidates.push({ headline: clean(match[5]), url, publishedAt, sourceName: "Charlotte Motor Speedway" });
  }
  return dedupeItems(candidates.map(toItem).filter((item): item is RawItem => item !== null));
}

export function parseOfficialFeed(xml: string, sourceName: string): RawItem[] {
  const candidates = parseFeedItems(xml, SOURCE).flatMap((entry): Candidate[] => {
    const url = absoluteUrl(itemLink(entry), sourceName === "Carolina Panthers" ? ENDPOINTS.panthers : ENDPOINTS.checkers);
    const publishedAt = validDate(entry.pubDate ?? entry.published ?? entry.updated ?? entry["dc:date"]);
    const headline = clean(entry.title);
    return url && publishedAt && headline ? [{ headline, url, publishedAt, sourceName }] : [];
  });
  return dedupeItems(candidates.map(toItem).filter((item): item is RawItem => item !== null));
}

const SOURCES = [
  { key: "hornets", url: ENDPOINTS.hornets, parse: parseHornetsIndex },
  { key: "charlotte-fc", url: ENDPOINTS.charlotteFc, parse: parseCharlotteFcIndex },
  { key: "knights", url: ENDPOINTS.knights, parse: parseKnightsIndex },
  { key: "speedway", url: ENDPOINTS.speedway, parse: parseSpeedwayIndex },
  { key: "panthers-rss", url: ENDPOINTS.panthers, parse: (body: string) => parseOfficialFeed(body, "Carolina Panthers") },
  { key: "checkers-rss", url: ENDPOINTS.checkers, parse: (body: string) => parseOfficialFeed(body, "Charlotte Checkers") },
] as const;

export async function fetchCharlotteMarketDirect(fetcher: PublicFetcher = fetchHtmlRespectingRobots): Promise<RawItem[]> {
  const batches = await Promise.all(SOURCES.map(async ({ key, url, parse }) => {
    try {
      const body = await fetcher(url, `${SOURCE}:charlotte:${key}`);
      return body ? parse(body) : [];
    } catch (error: unknown) {
      console.warn(`[${SOURCE}:charlotte:${key}] error:`, error instanceof Error ? error.message : String(error));
      return [];
    }
  }));
  return dedupeItems(batches.flat()).sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at));
}

export const charlotteMarketDirectTestHooks = { endpoints: ENDPOINTS };
