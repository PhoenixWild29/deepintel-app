// Bloomberg Business of Sports source agent.
//
// PUBLIC FEED / TOS POSTURE:
// - Uses the public podcast RSS endpoint advertised through podcast
//   directories for "Bloomberg Business of Sports":
//   https://www.omnycontent.com/d/playlist/e73c998e-6e60-432f-8610-ae210140c5b1/45d06eaf-903f-4fe0-af63-ae390037634d/f14463f7-0fb6-47f3-b35d-ae390037635b/podcast.rss
// - Apple Podcasts identifies the show as Bloomberg, Sports News, updated
//   weekly. Podnews describes the underlying data as coming from the open RSS
//   feed. This is podcast metadata, not scraped Bloomberg article content.
// - Bloomberg/Bloomberg podcast terms restrict reuse and text/data mining.
//   This agent stores feed-provided episode title/summary/link only, with
//   provenance back to the episode, and does not use the feed for model
//   training or article-body extraction.
//
// AUTH_MODE:
// - BLOOMBERG_SPORTS_AUTH_MODE=public (default) uses the public podcast RSS.
// - BLOOMBERG_SPORTS_API_TOKEN is reserved for a future licensed tier.
// - Paid fetching is intentionally not implemented in Run E.

import type { RawItem } from "@/types";
import {
  classifySportsBusinessItem,
  dedupeItems,
  fetchText,
  itemDate,
  itemGuid,
  itemLink,
  itemSummary,
  parseFeedItems,
} from "./sports-source-utils";

const SOURCE = "bloomberg_sports";
const SOURCE_NAME = "Bloomberg Business of Sports";
const FEED_URL =
  "https://www.omnycontent.com/d/playlist/e73c998e-6e60-432f-8610-ae210140c5b1/45d06eaf-903f-4fe0-af63-ae390037634d/f14463f7-0fb6-47f3-b35d-ae390037635b/podcast.rss";
const PER_FEED_LIMIT = 12;

function authMode(): string {
  return (process.env.BLOOMBERG_SPORTS_AUTH_MODE || "public").toLowerCase();
}

export function parseBloombergSportsFeed(xml: string): RawItem[] {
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
      external_id: `bloomberg_sports:${guid}`,
      source: SOURCE,
      source_category: classification.category,
      source_name: SOURCE_NAME,
      url,
      headline,
      raw_summary: summary || "Bloomberg Business of Sports episode",
      published_at: itemDate(item),
      tags: Array.from(new Set(["bloomberg", "sports-business", "podcast", ...classification.tags])).slice(0, 6),
    });
  }
  return dedupeItems(out);
}

export async function fetchBloombergSports(): Promise<RawItem[]> {
  if (authMode() !== "public") {
    console.warn("[bloomberg-sports] paid/licensed auth mode is reserved but not implemented");
    return [];
  }
  try {
    const xml = await fetchText(FEED_URL, "bloomberg-sports");
    return xml ? parseBloombergSportsFeed(xml) : [];
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[bloomberg-sports] error:", msg);
    return [];
  }
}

export const bloombergSportsTestHooks = {
  parseBloombergSportsFeed,
};
