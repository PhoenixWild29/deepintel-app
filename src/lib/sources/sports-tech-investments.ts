// Sports tech investment tracker — pulls funding rounds + M&A from
// public RSS feeds and tags them with source_category = "investment".
//
// Two feeds today:
//   - Crunchbase News (broad startup news; we filter to sports-tech)
//   - SportTechie (whole feed is in-scope; everything passes)
//
// Filter strategy (Crunchbase only):
//   PASS if (sports-keyword AND money-keyword), OR
//   PASS if headline/summary mentions one of the seeded sports-tech
//   account names (entity allowlist fallback — covers cases like
//   "Hudl raises $40M Series D" where the headline has no "sport" word).
//
// Best-effort: a feed failure logs and returns []. Cron's
// Promise.allSettled keeps the run alive.

import { XMLParser } from "fast-xml-parser";
import { getServiceClient } from "../supabase";
import type { RawItem } from "@/types";
import { googleNewsRssEnabled } from "./google-news-access";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
});

interface RssItem {
  title: string;
  link: string;
  pubDate?: string;
  "dc:date"?: string;
  description?: string;
  guid?: string | { "#text": string };
}

interface FeedSpec {
  source: string;          // for external_id namespace
  source_name: string;     // human-readable
  url: string;
  filter: "sports_tech" | "passthrough";
  perFeedLimit: number;
}

// Build Google News RSS URLs for sports-tech investment queries. Google
// News is the primary feed because Crunchbase News rarely tags
// sports-tech in titles and SportTechie's RSS has been unreliable
// (cert expirations etc.). These queries are scoped tightly to keep
// signal high.
const GN_QUERIES = [
  '"sports tech" funding OR "Series A" OR "Series B" OR "Series C" OR "Series D"',
  '"sports technology" investment OR acquisition',
  'sports tech startup raises',
  '"sports betting" funding round',
  'sports-tech VC OR "venture capital"',
  'fan engagement startup funding',
  'esports investment OR funding',
];

function buildGoogleNewsFeeds(): FeedSpec[] {
  const root = "https://news.google.com/rss/search";
  return GN_QUERIES.map((q, idx) => {
    const params = new URLSearchParams({ q, hl: "en-US", gl: "US", ceid: "US:en" });
    return {
      source: `gn_invest_${idx}`,
      source_name: "Google News",
      url: `${root}?${params.toString()}`,
      // Google News results are already filtered by the query, so
      // passthrough — Claude will downgrade anything off-topic during
      // scoring.
      filter: "passthrough",
      perFeedLimit: 5,
    };
  });
}

const DIRECT_FEEDS: FeedSpec[] = [
  {
    source: "crunchbase",
    source_name: "Crunchbase News",
    url: "https://news.crunchbase.com/feed/",
    filter: "sports_tech",
    perFeedLimit: 30,
  },
  {
    source: "sporttechie",
    source_name: "SportTechie",
    url: "https://www.sporttechie.com/feed/",
    filter: "passthrough",
    perFeedLimit: 20,
  },
];

function activeFeeds(): FeedSpec[] {
  return [
    ...(googleNewsRssEnabled() ? buildGoogleNewsFeeds() : []),
    ...DIRECT_FEEDS,
  ];
}

const SPORTS_KEYWORDS = [
  "sport",
  "sports",
  "athlete",
  "league",
  "stadium",
  "fan",
  "esports",
  "nil",
  "broadcast",
  "streaming",
  "wager",
  "betting",
  "fitness",
];

const MONEY_KEYWORDS = [
  "raised",
  "funding",
  "series ",
  "seed round",
  "seed funding",
  "acquisition",
  "acquires",
  "acquired",
  "investment",
  "valuation",
  "round",
  "merger",
  "ipo",
  "spac",
];

function normalize(text: string): string {
  return text.toLowerCase();
}

function extractTags(text: string): string[] {
  const tags: string[] = ["investment"];
  const t = text.toLowerCase();
  // Series A-E
  const seriesMatch = t.match(/series\s+([a-e])\b/);
  if (seriesMatch) tags.push(`series-${seriesMatch[1]}`);
  if (/\bseed\b/.test(t)) tags.push("seed");
  if (/\b(acquisition|acquires|acquired|merger|m&a)\b/.test(t)) tags.push("m&a");
  if (/\b(ipo|spac)\b/.test(t)) tags.push(t.includes("ipo") ? "ipo" : "spac");
  if (/\bfunding\b/.test(t) && !tags.includes("funding")) tags.push("funding");
  // Cap at 5 to match existing tag conventions.
  return tags.slice(0, 5);
}

async function loadEntityAllowlist(): Promise<string[]> {
  // Pull canonical_names of accounts in sports-tech-adjacent industries
  // so e.g. "Hudl raises $40M" passes even without a sport-keyword in the
  // headline. Best-effort; a fetch failure just disables the fallback.
  try {
    const supa = getServiceClient();
    const { data, error } = await supa
      .from("accounts")
      .select("canonical_name, industry");
    if (error) {
      console.warn("[sports-tech-investments] entity allowlist fetch error:", error.message);
      return [];
    }
    const rows = (data as { canonical_name: string; industry: string | null }[] | null) || [];
    const sportsTechish = rows
      .filter((r) => {
        const ind = (r.industry || "").toLowerCase();
        return ind.includes("sports tech") || ind.includes("gaming") || ind.includes("media") || ind.includes("league") || ind.includes("agency");
      })
      .map((r) => r.canonical_name);
    return sportsTechish;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[sports-tech-investments] entity allowlist exception:", msg);
    return [];
  }
}

function passesFilter(headline: string, summary: string, allowlist: string[]): boolean {
  const haystack = `${headline} ${summary}`;
  const lc = normalize(haystack);

  const sportsHit = SPORTS_KEYWORDS.some((k) => lc.includes(k));
  const moneyHit = MONEY_KEYWORDS.some((k) => lc.includes(k));
  if (sportsHit && moneyHit) return true;

  // Entity allowlist fallback — if the item names a sports-tech account
  // we already know about, accept it without the keyword check.
  if (allowlist.length > 0) {
    const entityHit = allowlist.some((name) => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i").test(haystack);
    });
    if (entityHit && moneyHit) return true;
  }

  return false;
}

function transformItem(rss: RssItem, feed: FeedSpec): RawItem | null {
  const headline = String(rss.title || "").trim();
  if (!headline) return null;

  const url = typeof rss.link === "string" ? rss.link : "";
  const guid = typeof rss.guid === "object" ? rss.guid["#text"] : rss.guid;

  const cleanDesc = String(rss.description || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1500);

  const publishedAt = rss.pubDate || rss["dc:date"] || new Date().toISOString();

  return {
    external_id: `${feed.source}:${guid || url || headline}`,
    source: "sports_tech_investments",
    source_category: "investment",
    source_name: feed.source_name,
    url,
    headline,
    raw_summary: cleanDesc,
    published_at: new Date(publishedAt).toISOString(),
    tags: extractTags(`${headline} ${cleanDesc}`),
  };
}

// Per-feed timeout. RSS fetches with no timeout can stall the whole
// cron source phase if a feed degrades. 8s is plenty for these small
// feeds; anything slower is operationally broken and should be skipped.
const FEED_TIMEOUT_MS = 8_000;

async function fetchFeed(feed: FeedSpec, allowlist: string[]): Promise<RawItem[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(feed.url, {
      headers: { "User-Agent": "Mozilla/5.0 (DeepIntel-bot)" },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    console.warn(`[sports-tech-investments] ${feed.source}: HTTP ${res.status}`);
    return [];
  }
  const xml = await res.text();
  const parsed = parser.parse(xml);
  const itemsRaw = parsed?.rss?.channel?.item ?? parsed?.feed?.entry ?? [];
  const items: RssItem[] = Array.isArray(itemsRaw) ? itemsRaw : itemsRaw ? [itemsRaw] : [];

  const out: RawItem[] = [];
  for (const it of items.slice(0, feed.perFeedLimit)) {
    const transformed = transformItem(it, feed);
    if (!transformed) continue;
    if (feed.filter === "passthrough") {
      out.push(transformed);
      continue;
    }
    if (passesFilter(transformed.headline, transformed.raw_summary, allowlist)) {
      out.push(transformed);
    }
  }
  return out;
}

export async function fetchSportsTechInvestments(): Promise<RawItem[]> {
  const allowlist = await loadEntityAllowlist();
  const all: RawItem[] = [];
  for (const feed of activeFeeds()) {
    try {
      const items = await fetchFeed(feed, allowlist);
      all.push(...items);
      // Polite delay between feeds, matching google-news.ts pattern.
      await new Promise((r) => setTimeout(r, 250));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[sports-tech-investments] ${feed.source} error:`, msg);
    }
  }
  // Dedup by external_id AND by normalized URL within this batch.
  // Different feeds can echo the same story under different external_ids
  // (different `${source}:${guid}` prefixes) but the underlying URL is
  // usually identical. Strip query/fragment and trailing slash before
  // comparing so tracking params don't break dedup.
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  const out: RawItem[] = [];
  for (const i of all) {
    if (seenIds.has(i.external_id)) continue;
    const normalizedUrl = i.url
      ? i.url.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase()
      : "";
    if (normalizedUrl && seenUrls.has(normalizedUrl)) continue;
    seenIds.add(i.external_id);
    if (normalizedUrl) seenUrls.add(normalizedUrl);
    out.push(i);
  }
  return out;
}

export const sportsTechInvestmentsTestHooks = {
  activeFeedUrls: () => activeFeeds().map((feed) => feed.url),
};
