// PR Newswire RSS — free, no API key needed.
// Pulls the general news-releases feed plus the sports-specific feed, tags
// each item with source_category "deals" when sponsorship keywords appear
// in the headline or description, otherwise "news". This is intentionally
// conservative — Reasoner can always promote a "news" item later via
// scoring; we just bias the feed at ingest.

import { XMLParser } from "fast-xml-parser";
import type { RawItem } from "@/types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
});

interface Feed {
  url: string;
  baseTags: string[];
}

const FEEDS: Feed[] = [
  {
    url: "https://www.prnewswire.com/rss/news-releases-list.rss",
    baseTags: ["pr-newswire"],
  },
  {
    url: "https://www.prnewswire.com/rss/sports/sports-list.rss",
    baseTags: ["pr-newswire", "sports"],
  },
];

const SPONSORSHIP_KEYWORDS = [
  "sponsor",
  "partnership",
  "endorsement",
  "extends",
  "renews",
  "naming rights",
  "official partner",
];

const PER_FEED_LIMIT = 15;
const UA = "DeepIntel-bot/0.1 (research prototype)";

interface RssItem {
  title: string;
  link: string;
  pubDate?: string;
  description?: string;
  guid?: string | { "#text": string };
}

async function fetchOne(feed: Feed): Promise<RawItem[]> {
  let res: Response;
  try {
    res = await fetch(feed.url, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e: unknown) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || /abort|timeout/i.test(e.message))) {
      console.warn(`[pr-newswire] ${feed.url}: timeout after 10000ms`);
      return [];
    }
    throw e;
  }
  if (!res.ok) {
    console.warn(`[pr-newswire] ${feed.url}: HTTP ${res.status}`);
    return [];
  }
  const xml = await res.text();
  const parsed = parser.parse(xml);
  const items: RssItem[] = parsed?.rss?.channel?.item || [];
  if (!Array.isArray(items)) {
    return items ? [items as RssItem].slice(0, PER_FEED_LIMIT).map((i) => transform(i, feed)) : [];
  }
  return items.slice(0, PER_FEED_LIMIT).map((i) => transform(i, feed));
}

function transform(rss: RssItem, feed: Feed): RawItem {
  const cleanDesc = String(rss.description || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x?[0-9a-f]+;/gi, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const guidValue =
    typeof rss.guid === "object" && rss.guid !== null
      ? rss.guid["#text"]
      : typeof rss.guid === "string"
      ? rss.guid
      : String(rss.link || "");

  const headline = String(rss.title || "").trim();
  const haystack = `${headline} ${cleanDesc}`.toLowerCase();
  const matchesSponsorship = SPONSORSHIP_KEYWORDS.some((k) => haystack.includes(k));

  return {
    external_id: `prn:${guidValue}`,
    source: "pr_newswire",
    source_category: matchesSponsorship ? "deals" : "news",
    source_name: "PR Newswire",
    url: String(rss.link || ""),
    headline,
    raw_summary: cleanDesc.slice(0, 1500),
    published_at: new Date(rss.pubDate || Date.now()).toISOString(),
    tags: matchesSponsorship ? [...feed.baseTags, "sponsorship"] : feed.baseTags,
  };
}

export async function fetchPrNewswire(): Promise<RawItem[]> {
  const all: RawItem[] = [];
  for (const feed of FEEDS) {
    try {
      const items = await fetchOne(feed);
      all.push(...items);
      // Be polite — small delay between feeds.
      await new Promise((r) => setTimeout(r, 250));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[pr-newswire] error on ${feed.url}:`, msg);
    }
  }
  // Dedup by external_id within this batch.
  const seen = new Set<string>();
  return all.filter((i) => {
    if (seen.has(i.external_id)) return false;
    seen.add(i.external_id);
    return true;
  });
}
