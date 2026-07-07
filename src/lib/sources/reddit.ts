// Reddit RSS — completely free, no API key needed.
// Fetches /new.rss for a curated list of SportsBiz-relevant subreddits.
//
// Notes:
//  - Reddit will rate-limit aggressively if requests come in too fast or with no UA.
//    We set a custom User-Agent and pace requests at ~1/sec.
//  - We keep `raw_summary` short (Reddit posts can be long); the Reasoner doesn't need
//    the whole thread, just enough to score.

import { XMLParser } from "fast-xml-parser";
import type { RawItem } from "@/types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
});

interface SubredditTarget {
  sub: string;                  // subreddit name without /r/
  category: RawItem["source_category"];
  tags: string[];
}

const TARGETS: SubredditTarget[] = [
  // Direct sports-business signal
  { sub: "sportsbiz", category: "news", tags: ["reddit", "sportsbiz"] },
  // NIL / college football — Steve's podcast domain
  { sub: "CFB", category: "athlete", tags: ["reddit", "cfb", "nil"] },
  // PGA-adjacent
  { sub: "golf", category: "property", tags: ["reddit", "golf", "pga"] },
  // Brand / marketing strategy
  { sub: "marketing", category: "news", tags: ["reddit", "marketing"] },
];

const UA = "DeepIntel-bot/0.1 (research prototype)";
const PER_SUB_LIMIT = 8;

interface AtomEntry {
  title: string;
  link: string | { "@href": string };
  id: string;
  updated: string;
  published?: string;
  content?: string;
  author?: { name: string };
}

async function fetchOne(target: SubredditTarget): Promise<RawItem[]> {
  const url = `https://www.reddit.com/r/${encodeURIComponent(target.sub)}/new.rss?limit=${PER_SUB_LIMIT}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e: unknown) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || /abort|timeout/i.test(e.message))) {
      console.warn(`[reddit] r/${target.sub}: timeout after 10000ms`);
      return [];
    }
    throw e;
  }
  if (!res.ok) {
    console.warn(`[reddit] r/${target.sub}: HTTP ${res.status}`);
    return [];
  }
  const xml = await res.text();
  const parsed = parser.parse(xml);
  const entries: AtomEntry[] = parsed?.feed?.entry || [];
  if (!Array.isArray(entries)) {
    return entries ? [transform(entries as AtomEntry, target)] : [];
  }
  return entries.map((e) => transform(e, target));
}

function transform(e: AtomEntry, target: SubredditTarget): RawItem {
  const link = typeof e.link === "object" && e.link !== null ? e.link["@href"] : String(e.link || "");
  // Reddit content is HTML escaped; strip it to a plain summary capped at 600 chars.
  const cleanSummary = String(e.content || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z]+;/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 600);

  return {
    external_id: `reddit:${e.id}`,
    source: "reddit",
    source_category: target.category,
    source_name: `r/${target.sub}`,
    url: link,
    headline: String(e.title || "").trim(),
    raw_summary: cleanSummary || `Reddit post from r/${target.sub}`,
    published_at: new Date(e.updated || e.published || Date.now()).toISOString(),
    tags: target.tags,
  };
}

export async function fetchReddit(): Promise<RawItem[]> {
  const out: RawItem[] = [];
  for (const t of TARGETS) {
    try {
      const items = await fetchOne(t);
      out.push(...items);
      // Pace requests — Reddit is touchy.
      await new Promise((r) => setTimeout(r, 1000));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[reddit] r/${t.sub} error:`, msg);
    }
  }
  // Dedup within the batch.
  const seen = new Set<string>();
  return out.filter((i) => {
    if (seen.has(i.external_id)) return false;
    seen.add(i.external_id);
    return true;
  });
}
