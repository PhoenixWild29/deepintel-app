import type { RawItem } from "@/types";
import { createRssSource } from "./rss-source";
import { dedupeItems, delay } from "./sports-source-utils";

export const BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP = 100;

interface DirectFeedDefinition {
  key: string;
  sourceName: string;
  feedUrl: string;
  signalTypes?: readonly string[];
  fetch: () => Promise<RawItem[]>;
}

function feed(
  key: string,
  source: string,
  sourceName: string,
  feedUrl: string,
  signalTypes?: readonly string[],
): DirectFeedDefinition {
  const rss = createRssSource({
    source,
    sourceName,
    feedUrl,
    category: "news",
    tags: ["buy-signal-direct", source],
    cap: BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP,
  });
  return { key, sourceName, feedUrl, signalTypes, fetch: rss.fetch };
}

export const BUY_SIGNAL_DIRECT_FEEDS: readonly DirectFeedDefinition[] = [
  feed(
    "pr-newswire-people-culture",
    "buy_signal_pr_newswire",
    "PR Newswire People & Culture",
    "https://www.prnewswire.com/rss/multicultural-latest-news/multicultural-latest-news-list.rss",
    ["executive_move"],
  ),
  feed(
    "globe-newswire-management-changes",
    "buy_signal_globe_newswire",
    "GlobeNewswire Management Changes",
    "https://www.globenewswire.com/RssFeed/subjectcode/86-Management%20Changes/feedTitle/GlobeNewswire%20-%20Management%20Changes",
    ["executive_move"],
  ),
  feed(
    "globe-newswire-directors-officers",
    "buy_signal_globe_newswire",
    "GlobeNewswire Directors and Officers",
    "https://www.globenewswire.com/RssFeed/subjectcode/11-Directors%20And%20Officers/feedTitle/GlobeNewswire%20-%20Directors%20And%20Officers",
    ["executive_move"],
  ),
  feed(
    "globe-newswire-media-agencies",
    "buy_signal_globe_newswire",
    "GlobeNewswire Media Agencies",
    "https://www.globenewswire.com/RssFeed/industry/5555-Media%20Agencies/feedTitle/GlobeNewswire%20-%20Industry%20News%20on%20Media%20Agencies",
    ["agency_change"],
  ),
  feed(
    "globe-newswire-business-contracts",
    "buy_signal_globe_newswire",
    "GlobeNewswire Business Contracts",
    "https://www.globenewswire.com/RssFeed/subjectcode/7-Business%20Contracts/feedTitle/GlobeNewswire%20-%20Business%20Contracts",
    ["agency_change"],
  ),
  feed(
    "globe-newswire-construction",
    "buy_signal_globe_newswire",
    "GlobeNewswire Construction",
    "https://www.globenewswire.com/RssFeed/industry/50101010-Construction/feedTitle/GlobeNewswire%20-%20Industry%20News%20on%20Construction",
    ["venue_project"],
  ),
  feed(
    "pr-newswire-sports",
    "buy_signal_pr_newswire",
    "PR Newswire Sports",
    "https://www.prnewswire.com/rss/sports-latest-news/sports-latest-news-list.rss",
    ["venue_project"],
  ),
  feed(
    "globe-newswire-sports",
    "buy_signal_globe_newswire",
    "GlobeNewswire Sports",
    "https://www.globenewswire.com/RssFeed/subjectcode/38-Sports/feedTitle/GlobeNewswire%20-%20Sports",
    ["venue_project"],
  ),
  feed(
    "globe-newswire-company-announcement",
    "buy_signal_globe_newswire",
    "GlobeNewswire Company Announcement",
    "https://www.globenewswire.com/RssFeed/subjectcode/9-Company%20Announcement/feedTitle/GlobeNewswire%20-%20Company%20Announcement",
    ["expansion", "sponsorship_spend"],
  ),
  feed(
    "pr-newswire-general-business",
    "buy_signal_pr_newswire",
    "PR Newswire General Business",
    "https://www.prnewswire.com/rss/general-business-latest-news/general-business-latest-news-list.rss",
    ["expansion", "sponsorship_spend"],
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
  signalTypes?: readonly string[];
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
      signalTypes: definition.signalTypes,
      items: dedupeItems(items),
    });
    if (index < BUY_SIGNAL_DIRECT_FEEDS.length - 1) await delay();
  }
  return results;
}
