import type { RawItem } from "@/types";
import { createRssSource } from "./rss-source";
import { dedupeItems, delay } from "./sports-source-utils";

export const BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP = 100;

interface DirectFeedDefinition {
  key: string;
  sourceName: string;
  feedUrl: string;
  fetch: () => Promise<RawItem[]>;
}

function feed(
  key: string,
  source: string,
  sourceName: string,
  feedUrl: string,
): DirectFeedDefinition {
  const rss = createRssSource({
    source,
    sourceName,
    feedUrl,
    category: "news",
    tags: ["buy-signal-direct", source],
    cap: BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP,
  });
  return { key, sourceName, feedUrl, fetch: rss.fetch };
}

export const BUY_SIGNAL_DIRECT_FEEDS: readonly DirectFeedDefinition[] = [
  feed(
    "pr-newswire-general",
    "buy_signal_pr_newswire",
    "PR Newswire",
    "https://www.prnewswire.com/rss/news-releases-list.rss",
  ),
  feed(
    "pr-newswire-sports",
    "buy_signal_pr_newswire",
    "PR Newswire",
    "https://www.prnewswire.com/rss/sports/sports-list.rss",
  ),
  feed(
    "globe-newswire-sports",
    "buy_signal_globe_newswire",
    "GlobeNewswire Sports",
    "https://www.globenewswire.com/RssFeed/subjectcode/38-Sports/feedTitle/GlobeNewswire%20-%20Sports",
  ),
  feed(
    "roastbrief",
    "buy_signal_roastbrief",
    "Roastbrief",
    "https://roastbrief.us/feed/",
  ),
  feed(
    "stadiumdb",
    "buy_signal_stadiumdb",
    "StadiumDB",
    "https://stadiumdb.com/rss/news",
  ),
  feed(
    "ministry-of-sport",
    "buy_signal_ministry_of_sport",
    "Ministry of Sport",
    "https://ministryofsport.com/feed/",
  ),
  feed(
    "brand-innovators",
    "buy_signal_brand_innovators",
    "Brand Innovators",
    "https://brand-innovators.com/feed/",
  ),
] as const;

export interface BuySignalDirectFeedResult {
  key: string;
  sourceName: string;
  feedUrl: string;
  items: RawItem[];
}

export async function fetchBuySignalDirectFeeds(): Promise<BuySignalDirectFeedResult[]> {
  const results: BuySignalDirectFeedResult[] = [];
  for (const [index, definition] of BUY_SIGNAL_DIRECT_FEEDS.entries()) {
    const items = await definition.fetch();
    results.push({
      key: definition.key,
      sourceName: definition.sourceName,
      feedUrl: definition.feedUrl,
      items: dedupeItems(items),
    });
    if (index < BUY_SIGNAL_DIRECT_FEEDS.length - 1) await delay();
  }
  return results;
}
