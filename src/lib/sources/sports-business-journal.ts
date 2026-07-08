// Sports Business Journal source agent.
//
// PUBLIC FEED / TOS POSTURE:
// - No usable public SBJ RSS endpoint was found for Run E.
// - SBJ's FAQ says daily aggregated content and multiple news feeds require
//   SBJ All Access. Its user agreement footer says site material may not be
//   reproduced, distributed, transmitted, cached, or otherwise used without
//   prior written permission.
// - Therefore this agent is registered but disabled by default. It never
//   scrapes SBJ pages or attempts to bypass paywalls. If Steve provides a
//   licensed RSS/feed URL, set the explicit env switch below and the agent can
//   read that feed without code restructuring.
//
// AUTH_MODE:
// - SPORTS_BUSINESS_JOURNAL_ENABLED=1 opt-in is required.
// - SPORTS_BUSINESS_JOURNAL_AUTH_MODE=public-rss reads only
//   SPORTS_BUSINESS_JOURNAL_FEED_URL, assumed to be a licensed/public feed URL.
// - SPORTS_BUSINESS_JOURNAL_AUTH_MODE=subscriber is reserved but stubbed.
// - SPORTS_BUSINESS_JOURNAL_USERNAME and SPORTS_BUSINESS_JOURNAL_PASSWORD are
//   reserved for a future subscriber integration. Paid fetching is not
//   implemented in Run E.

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

const SOURCE = "sports_business_journal";
const SOURCE_NAME = "Sports Business Journal";
const PER_FEED_LIMIT = 15;

function enabled(): boolean {
  return process.env.SPORTS_BUSINESS_JOURNAL_ENABLED === "1";
}

function authMode(): string {
  return (process.env.SPORTS_BUSINESS_JOURNAL_AUTH_MODE || "disabled").toLowerCase();
}

function feedUrl(): string {
  return process.env.SPORTS_BUSINESS_JOURNAL_FEED_URL || "";
}

export function parseSportsBusinessJournalFeed(xml: string): RawItem[] {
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
      external_id: `sbj:${guid}`,
      source: SOURCE,
      source_category: classification.category,
      source_name: SOURCE_NAME,
      url,
      headline,
      raw_summary: summary || "Sports Business Journal feed item",
      published_at: itemDate(item),
      tags: Array.from(new Set(["sbj", ...classification.tags])).slice(0, 6),
    });
  }
  return dedupeItems(out);
}

export async function fetchSportsBusinessJournal(): Promise<RawItem[]> {
  if (!enabled()) return [];

  const mode = authMode();
  if (mode === "subscriber") {
    console.warn("[sports-business-journal] subscriber auth seam is reserved but not implemented");
    return [];
  }
  if (mode !== "public-rss") {
    console.warn("[sports-business-journal] disabled: set AUTH_MODE=public-rss with a licensed feed URL");
    return [];
  }

  const url = feedUrl();
  if (!url) {
    console.warn("[sports-business-journal] disabled: SPORTS_BUSINESS_JOURNAL_FEED_URL is empty");
    return [];
  }

  try {
    const xml = await fetchText(url, "sports-business-journal");
    return xml ? parseSportsBusinessJournalFeed(xml) : [];
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[sports-business-journal] error:", msg);
    return [];
  }
}

export const sportsBusinessJournalTestHooks = {
  parseSportsBusinessJournalFeed,
};
