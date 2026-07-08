// ESPN source agent.
//
// PUBLIC FEEDS / TOS POSTURE:
// - Uses ESPN's documented public RSS endpoints from the ESPN RSS FAQ:
//   https://www.espn.com/espn/rss/news
//   https://www.espn.com/espn/rss/nfl/news
//   https://www.espn.com/espn/rss/nba/news
//   https://www.espn.com/espn/rss/mlb/news
//   https://www.espn.com/espn/rss/nhl/news
//   https://www.espn.com/espn/rss/ncf/news
//   https://www.espn.com/espn/rss/ncb/news
//   https://www.espn.com/espn/rss/soccer/news
// - ESPN RSS terms allow feed reading via aggregators and require link-back,
//   attribution, no modification, and no ads around RSS content. This agent
//   stores feed-provided headline/summary/link only and does not scrape pages.
//
// AUTH_MODE:
// - ESPN_AUTH_MODE=public (default) uses documented RSS feeds.
// - ESPN_API_KEY is reserved for a future licensed tier.
// - Paid fetching is intentionally not implemented in Run E.

import type { RawItem } from "@/types";
import {
  classifySportsBusinessItem,
  dedupeItems,
  delay,
  fetchText,
  itemDate,
  itemGuid,
  itemLink,
  itemSummary,
  parseFeedItems,
} from "./sports-source-utils";

const SOURCE = "espn";
const PER_FEED_LIMIT = 8;

interface FeedSpec {
  url: string;
  sourceName: string;
  tags: string[];
}

const FEEDS: FeedSpec[] = [
  { url: "https://www.espn.com/espn/rss/news", sourceName: "ESPN Top Headlines", tags: ["espn"] },
  { url: "https://www.espn.com/espn/rss/nfl/news", sourceName: "ESPN NFL", tags: ["espn", "nfl"] },
  { url: "https://www.espn.com/espn/rss/nba/news", sourceName: "ESPN NBA", tags: ["espn", "nba"] },
  { url: "https://www.espn.com/espn/rss/mlb/news", sourceName: "ESPN MLB", tags: ["espn", "mlb"] },
  { url: "https://www.espn.com/espn/rss/nhl/news", sourceName: "ESPN NHL", tags: ["espn", "nhl"] },
  { url: "https://www.espn.com/espn/rss/ncf/news", sourceName: "ESPN College Football", tags: ["espn", "college-football"] },
  { url: "https://www.espn.com/espn/rss/ncb/news", sourceName: "ESPN College Basketball", tags: ["espn", "college-basketball"] },
  { url: "https://www.espn.com/espn/rss/soccer/news", sourceName: "ESPN Soccer", tags: ["espn", "soccer"] },
];

function authMode(): string {
  return (process.env.ESPN_AUTH_MODE || "public").toLowerCase();
}

export function parseEspnFeed(xml: string, feed: FeedSpec = FEEDS[0]): RawItem[] {
  const items = parseFeedItems(xml, SOURCE).slice(0, PER_FEED_LIMIT);
  const out: RawItem[] = [];
  for (const item of items) {
    const headline = String(item.title || "").trim();
    if (!headline) continue;
    const url = itemLink(item);
    const guid = itemGuid(item) || url || headline;
    const summary = itemSummary(item);
    const classification = classifySportsBusinessItem(headline, summary);

    out.push({
      external_id: `espn:${guid}`,
      source: SOURCE,
      source_category: classification.category,
      source_name: feed.sourceName,
      url,
      headline,
      raw_summary: summary || "ESPN RSS item",
      published_at: itemDate(item),
      tags: Array.from(new Set([...feed.tags, ...classification.tags])).slice(0, 6),
    });
  }
  return dedupeItems(out);
}

async function fetchOne(feed: FeedSpec): Promise<RawItem[]> {
  const xml = await fetchText(feed.url, "espn");
  return xml ? parseEspnFeed(xml, feed) : [];
}

export async function fetchEspn(): Promise<RawItem[]> {
  if (authMode() !== "public") {
    console.warn("[espn] paid/licensed auth mode is reserved but not implemented");
    return [];
  }

  const all: RawItem[] = [];
  for (const feed of FEEDS) {
    try {
      all.push(...(await fetchOne(feed)));
      await delay();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[espn] ${feed.url} error:`, msg);
    }
  }
  return dedupeItems(all);
}

export const espnTestHooks = {
  parseEspnFeed,
  feeds: FEEDS,
};
