import { createHash } from "node:crypto";
import type { RawItem } from "@/types";
import { dedupeItems } from "./sports-source-utils";
import { createHtmlIndexSource, fetchHtmlRespectingRobots } from "./html-index-source";

const PARTNERS_URL = "https://www.mlssoccer.com/about/official-partners";

const mlsNewsIndex = createHtmlIndexSource({
  source: "mls_news",
  sourceName: "MLS News",
  indexUrl: "https://www.mlssoccer.com/news",
  pathPattern: /^\/news\/(?!all-news(?:\/|$))[a-z0-9-]+\/?$/i,
  cap: 3,
  priorityCategory: "deals",
  tags: ["mls", "soccer"],
  sponsorshipGate: true,
});

export function parseMlsPartners(html: string, fetchedAtMs = Date.now()): RawItem[] {
  const section = html.match(/<h2[^>]*>\s*Corporate Partners\s*<\/h2>([\s\S]*?)(?:<h2|MLS NEXT Pro)/i)?.[1] ?? "";
  const partners = [...section.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((match) => match[1].replace(/<[^>]+>/g, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const unique = [...new Set(partners)].sort((a, b) => a.localeCompare(b));
  if (!unique.length) return [];
  const signature = createHash("sha256").update(unique.join("\n")).digest("hex").slice(0, 24);
  return [{
    external_id: `mls_partners:${signature}`,
    source: "mls_news",
    source_category: "deals",
    source_name: "MLS Official Partners",
    url: PARTNERS_URL,
    headline: `MLS official partner roster snapshot: ${unique.length} partners`,
    raw_summary: unique.join(", "),
    published_at: new Date(fetchedAtMs).toISOString(),
    tags: ["mls", "official-partners", "roster-diff"],
  }];
}

const parse = (newsHtml: string, partnersHtml = "", fetchedAtMs = Date.now()): RawItem[] =>
  dedupeItems([
    ...mlsNewsIndex.parse(newsHtml, fetchedAtMs),
    ...parseMlsPartners(partnersHtml, fetchedAtMs),
  ]).slice(0, 4);

const fetchMlsNews = async (): Promise<RawItem[]> => {
  try {
    const newsHtml = await fetchHtmlRespectingRobots(mlsNewsIndex.config.indexUrl, "mls_news");
    const partnersHtml = await fetchHtmlRespectingRobots(PARTNERS_URL, "mls_news");
    return parse(newsHtml ?? "", partnersHtml ?? "");
  } catch (error: unknown) {
    console.warn("[mls_news] error:", error instanceof Error ? error.message : String(error));
    return [];
  }
};

export const mlsNewsSource = { config: { ...mlsNewsIndex.config, cap: 4 }, parse, fetch: fetchMlsNews };
export { fetchMlsNews };
