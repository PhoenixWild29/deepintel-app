import { createHash } from "node:crypto";
import type { RawItem } from "@/types";
import {
  cleanText,
  dedupeItems,
  fetchText,
  itemDate,
  itemGuid,
  itemLink,
  parseFeedItems,
} from "./sports-source-utils";

export interface RssSourceConfig {
  source: string;
  sourceName: string;
  feedUrl: string;
  category: RawItem["source_category"];
  tags: string[];
  cap: number;
}

function canonicalUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (/^(utm_|ref$|source$|campaign$)/i.test(key)) parsed.searchParams.delete(key);
    }
    parsed.searchParams.sort();
    return parsed.toString().replace(/\/$/, "");
  } catch {
    return url.replace(/[?#].*$/, "").replace(/\/$/, "");
  }
}

function fallbackId(url: string, headline: string): string {
  return createHash("sha256").update(canonicalUrl(url) || headline).digest("hex").slice(0, 24);
}

export function createRssSource(config: RssSourceConfig) {
  const parse = (xml: string, fetchedAtMs = Date.now()): RawItem[] => {
    const out: RawItem[] = [];
    for (const item of parseFeedItems(xml, config.source)) {
      const headline = cleanText(item.title, 500);
      if (!headline) continue;
      const url = itemLink(item);
      const guid = itemGuid(item);
      // New Lane A feeds retain only publisher-provided headline/summary fields.
      // In particular, this never falls through to content:encoded article bodies.
      const summary = cleanText(item.description ?? item.summary ?? item["itunes:summary"] ?? "");
      out.push({
        external_id: `${config.source}:${guid || fallbackId(url, headline)}`,
        source: config.source,
        source_category: config.category,
        source_name: config.sourceName,
        url,
        headline,
        raw_summary: summary || `${config.sourceName} feed item`,
        published_at: itemDate(item, fetchedAtMs),
        tags: config.tags,
      });
    }
    return dedupeItems(out).slice(0, config.cap);
  };

  const fetchSource = async (): Promise<RawItem[]> => {
    try {
      const xml = await fetchText(config.feedUrl, config.source);
      return xml ? parse(xml) : [];
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[${config.source}] error:`, message);
      return [];
    }
  };

  return { config, parse, fetch: fetchSource };
}
