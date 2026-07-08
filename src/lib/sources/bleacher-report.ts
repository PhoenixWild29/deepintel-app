// Bleacher Report source agent.
//
// PUBLIC FEED / TOS POSTURE:
// - Uses Bleacher Report's footer-linked RSS endpoint:
//   https://feeds.bleacherreport.com/articles
// - Bleacher Report exposes the RSS link from its public homepage footer.
// - Terms posture reviewed 2026-07-08: Terms grant personal/noncommercial
//   service use and restrict copying/derivative use of B/R content. This
//   agent stores only feed-provided headline, summary excerpt, and link-back
//   provenance. It does not scrape article bodies or bypass access controls.
//
// AUTH_MODE:
// - BLEACHER_REPORT_AUTH_MODE=public (default) uses the public RSS feed.
// - BLEACHER_REPORT_API_TOKEN is reserved for a future licensed/paid tier.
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

const SOURCE = "bleacher_report";
const SOURCE_NAME = "Bleacher Report";
const FEED_URL = "https://feeds.bleacherreport.com/articles";
const PER_FEED_LIMIT = 20;

function authMode(): string {
  return (process.env.BLEACHER_REPORT_AUTH_MODE || "public").toLowerCase();
}

export function parseBleacherReportFeed(xml: string): RawItem[] {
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
      external_id: `br:${guid}`,
      source: SOURCE,
      source_category: classification.category,
      source_name: SOURCE_NAME,
      url,
      headline,
      raw_summary: summary || "Bleacher Report RSS item",
      published_at: itemDate(item),
      tags: Array.from(new Set(["bleacher-report", ...classification.tags])).slice(0, 6),
    });
  }
  return dedupeItems(out);
}

export async function fetchBleacherReport(): Promise<RawItem[]> {
  if (authMode() !== "public") {
    console.warn("[bleacher-report] paid/licensed auth mode is reserved but not implemented");
    return [];
  }
  try {
    const xml = await fetchText(FEED_URL, "bleacher-report");
    return xml ? parseBleacherReportFeed(xml) : [];
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[bleacher-report] error:", msg);
    return [];
  }
}

export const bleacherReportTestHooks = {
  parseBleacherReportFeed,
};
