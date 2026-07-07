// Google News RSS — the workhorse free source for client news, sports news, deals, etc.
// No API key needed. We construct RSS URLs and parse with fast-xml-parser.

import { XMLParser } from "fast-xml-parser";
import type { RawItem } from "@/types";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
});

interface Query {
  q: string;                  // search string
  category: RawItem["source_category"];
  tags: string[];
}

// Curated SportsBiz-relevant queries. Tuned for signal, not volume.
const QUERIES: Query[] = [
  // Anchor clients — focused on sponsorship/marketing, not all corp news.
  { q: '"Wells Fargo" sponsorship', category: "client", tags: ["wells-fargo"] },
  { q: '"Wells Fargo Championship"', category: "client", tags: ["wells-fargo","pga"] },
  { q: '"Prudential" sponsorship sports', category: "client", tags: ["prudential"] },
  { q: '"AAA" sponsorship golf OR PGA OR NASCAR', category: "client", tags: ["aaa"] },
  { q: '"AWS" sports partnership OR sponsorship', category: "client", tags: ["aws"] },
  { q: '"HSBC" sponsorship sports', category: "client", tags: ["hsbc"] },
  { q: '"UnitedHealth" sponsorship sports', category: "client", tags: ["unitedhealth"] },

  // Sponsorship deals — broad market signal
  { q: 'sponsorship deal sports "extends" OR "renews" OR "signs"', category: "deals", tags: ["deals"] },
  { q: 'NFL sponsorship deal', category: "deals", tags: ["nfl","deals"] },
  { q: 'PGA TOUR sponsorship deal OR partnership', category: "deals", tags: ["pga","deals"] },
  { q: 'NIL deal collegiate', category: "athlete", tags: ["nil","athlete"] },

  // Competitor intel
  { q: '"Genius Sports"', category: "competitor", tags: ["genius-sports"] },
  { q: '"Relo Metrics"', category: "competitor", tags: ["relo-metrics"] },
  { q: '"TwelveLabs"', category: "competitor", tags: ["twelvelabs"] },
  { q: '"Kantar Sport" OR "Hookit"', category: "competitor", tags: ["kantar"] },
  { q: '"GumGum"', category: "competitor", tags: ["gumgum"] },

  // Capital / M&A in sports tech
  { q: '"sports tech" funding OR "Series A" OR "Series B" OR "Series C" OR "Series D"', category: "capital", tags: ["funding"] },
  { q: '"sports technology" acquisition', category: "capital", tags: ["m&a"] },

  // Property / league
  { q: 'PGA TOUR media rights', category: "property", tags: ["pga","rights"] },
  { q: 'NCAA NIL ruling', category: "property", tags: ["ncaa","nil"] },

  // Athletes (NIL)
  { q: '"NIL" deal athlete signed', category: "athlete", tags: ["nil"] },

  // General sports business
  { q: '"sports business" sponsorship', category: "news", tags: ["sbj"] },
];

const ROOT = "https://news.google.com/rss/search";

function buildUrl(q: string): string {
  // hl=en-US, gl=US, ceid=US:en for US English news.
  const params = new URLSearchParams({
    q,
    hl: "en-US",
    gl: "US",
    ceid: "US:en",
  });
  return `${ROOT}?${params.toString()}`;
}

interface RssItem {
  title: string;
  link: string;
  pubDate: string;
  description: string;
  source?: string | { "#text": string; "@url": string };
  guid?: string;
}

async function fetchOne(query: Query, perQueryLimit = 5): Promise<RawItem[]> {
  const url = buildUrl(query.q);
  let res: Response;
  try {
    res = await fetch(url, {
      // Set a UA — Google can return empty without one.
      headers: { "User-Agent": "Mozilla/5.0 (DeepIntel-bot)" },
      signal: AbortSignal.timeout(10_000),
      // 10s timeout via AbortController if you want; basic for v0.1.
    });
  } catch (e: unknown) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || /abort|timeout/i.test(e.message))) {
      console.warn("[google-news] fetch timeout after 10000ms");
      return [];
    }
    throw e;
  }
  if (!res.ok) {
    console.warn(`[google-news] ${query.q}: HTTP ${res.status}`);
    return [];
  }
  const xml = await res.text();
  const parsed = parser.parse(xml);
  const items: RssItem[] = parsed?.rss?.channel?.item || [];
  if (!Array.isArray(items)) {
    return items ? [items as RssItem].slice(0, perQueryLimit).map((i) => transform(i, query)) : [];
  }
  return items.slice(0, perQueryLimit).map((i) => transform(i, query));
}

function transform(rss: RssItem, query: Query): RawItem {
  // Strip HTML from description.
  const cleanDesc = String(rss.description || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const sourceName =
    typeof rss.source === "object" && rss.source !== null
      ? rss.source["#text"]
      : typeof rss.source === "string"
      ? rss.source
      : "Google News";

  // Use the link as the external_id; Google News usually includes a unique ?ceid token.
  const externalId = `gn:${rss.link || rss.guid}`;

  return {
    external_id: externalId,
    source: "google_news",
    source_category: query.category,
    source_name: sourceName,
    url: rss.link,
    headline: String(rss.title || "").trim(),
    raw_summary: cleanDesc,
    published_at: new Date(rss.pubDate || Date.now()).toISOString(),
    tags: query.tags,
  };
}

export async function fetchGoogleNews(): Promise<RawItem[]> {
  const all: RawItem[] = [];
  for (const q of QUERIES) {
    try {
      const items = await fetchOne(q);
      all.push(...items);
      // Be polite — small delay between queries.
      await new Promise((r) => setTimeout(r, 250));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[google-news] error on "${q.q}":`, msg);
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
