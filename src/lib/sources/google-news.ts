// Google News RSS — curated SportsBiz queries with bounded four-hour rotation.

import { XMLParser } from "fast-xml-parser";
import type { RawItem } from "@/types";
import { FOCUS_AREA_TAG_PREFIX, type FocusAreaKey } from "@/lib/focus-areas";
import { SOURCE_TIMEOUT_MS, SOURCE_UA } from "./sports-source-utils";
import { googleNewsRssEnabled } from "./google-news-access";

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@" });

export interface GoogleNewsQuery {
  q: string;
  category: RawItem["source_category"];
  tags: string[];
  focusArea?: FocusAreaKey;
}

export const CORE_QUERIES: GoogleNewsQuery[] = [
  { q: '"Wells Fargo" sponsorship', category: "client", tags: ["wells-fargo"] },
  { q: '"Wells Fargo Championship"', category: "client", tags: ["wells-fargo", "pga"] },
  { q: '"Prudential" sponsorship sports', category: "client", tags: ["prudential"] },
  { q: '"AAA" sponsorship golf OR PGA OR NASCAR', category: "client", tags: ["aaa"] },
  { q: '"AWS" sports partnership OR sponsorship', category: "client", tags: ["aws"] },
  { q: '"HSBC" sponsorship sports', category: "client", tags: ["hsbc"] },
  { q: '"UnitedHealth" sponsorship sports', category: "client", tags: ["unitedhealth"] },
  { q: 'sponsorship deal sports "extends" OR "renews" OR "signs"', category: "deals", tags: ["deals"] },
];

const EXISTING_ROTATING_QUERIES: GoogleNewsQuery[] = [
  { q: "NFL sponsorship deal", category: "deals", tags: ["nfl", "deals"] },
  { q: "PGA TOUR sponsorship deal OR partnership", category: "deals", tags: ["pga", "deals"] },
  { q: "NIL deal collegiate", category: "athlete", tags: ["nil", "athlete"] },
  { q: "PGA TOUR media rights", category: "property", tags: ["pga", "rights"] },
  { q: "NCAA NIL ruling", category: "property", tags: ["ncaa", "nil"] },
  { q: '"NIL" deal athlete signed', category: "athlete", tags: ["nil"] },
  { q: '"sports business" sponsorship', category: "news", tags: ["sbj"] },
];

export const COMPETITOR_QUERIES: GoogleNewsQuery[] = [
  { q: '"Genius Sports"', category: "competitor", tags: ["genius-sports"] },
  { q: '"Relo Metrics"', category: "competitor", tags: ["relo-metrics"] },
  { q: '"SponsorCX"', category: "competitor", tags: ["sponsorcx"] },
  { q: '"Trajektory"', category: "competitor", tags: ["trajektory"] },
  { q: '"KORE Software" OR "KORE Planning"', category: "competitor", tags: ["kore-software"] },
  { q: '"Blinkfire Analytics"', category: "competitor", tags: ["blinkfire"] },
  { q: '"TwelveLabs"', category: "competitor", tags: ["twelvelabs"] },
  { q: '"Kantar Sport" OR ("Hookit" sponsorship measurement)', category: "competitor", tags: ["kantar"] },
  { q: '"GumGum"', category: "competitor", tags: ["gumgum"] },
  { q: '"sports tech" funding OR "Series A" OR "Series B" OR "Series C" OR "Series D"', category: "capital", tags: ["funding"] },
  { q: '"sports technology" acquisition', category: "capital", tags: ["m&a"] },
];

const LEAGUE_PROXY_TARGETS = [
  { term: '"NFL"', tag: "nfl" },
  { term: '"NBA"', tag: "nba" },
  { term: '"MLB"', tag: "mlb" },
  { term: '"NHL"', tag: "nhl" },
  { term: '"MLS"', tag: "mls" },
  { term: '"PGA TOUR"', tag: "pga" },
  { term: '"NASCAR"', tag: "nascar" },
  { term: '"Formula 1"', tag: "formula-1" },
  { term: '("USOPC" OR "LA28")', tag: "olympics" },
  { term: '"FIFA"', tag: "fifa" },
  { term: '"NCAA"', tag: "ncaa" },
  { term: '"College Football Playoff"', tag: "college-football-playoff" },
] as const;

const EXPANSION_QUERIES: GoogleNewsQuery[] = [
  ...LEAGUE_PROXY_TARGETS.flatMap(({ term, tag }) => [
    { q: `${term} "sponsorship announcement"`, category: "deals" as const, tags: [tag, "deals"] },
    { q: `${term} "official partner"`, category: "deals" as const, tags: [tag, "deals"] },
  ]),
  { q: '"Sports Business Journal" sponsorship', category: "deals", tags: ["sbj", "paywall-proxy"] },
  { q: '"Sports Business Journal" Europe sponsorship', category: "deals", tags: ["sbj-europe", "paywall-proxy"] },
];

export const FOCUS_AREA_QUERY_GROUPS: Record<FocusAreaKey, GoogleNewsQuery[]> = {
  "charlotte-market": [
    { q: '"Carolina Panthers" sponsorship OR partnership', category: "deals", tags: ["panthers"], focusArea: "charlotte-market" },
    { q: '"Charlotte Hornets" sponsorship OR partnership', category: "deals", tags: ["hornets"], focusArea: "charlotte-market" },
    { q: '"Charlotte Knights" sponsorship OR partnership', category: "deals", tags: ["knights"], focusArea: "charlotte-market" },
    { q: '"Charlotte Checkers" sponsorship OR partnership', category: "deals", tags: ["checkers"], focusArea: "charlotte-market" },
    { q: '"Charlotte FC" sponsorship OR partnership', category: "deals", tags: ["charlotte-fc"], focusArea: "charlotte-market" },
    { q: '"Charlotte Motor Speedway" sponsorship OR partnership', category: "deals", tags: ["charlotte-motor-speedway"], focusArea: "charlotte-market" },
    { q: '("Queens University of Charlotte" OR "Queens Royals") sponsorship', category: "property", tags: ["queens"], focusArea: "charlotte-market" },
    { q: '("Davidson College" OR "Davidson Wildcats") sponsorship', category: "property", tags: ["davidson"], focusArea: "charlotte-market" },
    { q: '("UNC Charlotte" OR "Charlotte 49ers") sponsorship', category: "property", tags: ["unc-charlotte"], focusArea: "charlotte-market" },
    { q: 'Charlotte (venue OR arena OR stadium) (sponsorship OR "sports business")', category: "property", tags: ["charlotte", "venues"], focusArea: "charlotte-market" },
  ],
  "college-athletics": [
    { q: 'ACC sponsorship OR "official partner"', category: "deals", tags: ["acc"], focusArea: "college-athletics" },
    { q: 'SEC sponsorship OR "official partner"', category: "deals", tags: ["sec"], focusArea: "college-athletics" },
    { q: '"Big Ten" sponsorship OR "official partner"', category: "deals", tags: ["big-ten"], focusArea: "college-athletics" },
    { q: '"Big 12" sponsorship OR "official partner"', category: "deals", tags: ["big-12"], focusArea: "college-athletics" },
    { q: '"NIL deal" college OR collegiate', category: "athlete", tags: ["nil", "deals"], focusArea: "college-athletics" },
    { q: '"College Football Playoff" sponsorship', category: "deals", tags: ["college-football-playoff"], focusArea: "college-athletics" },
    { q: 'college ("naming rights" OR "multimedia rights")', category: "property", tags: ["college-rights"], focusArea: "college-athletics" },
  ],
  "golf-premium": [
    { q: '"PGA TOUR" sponsorship OR "official partner"', category: "deals", tags: ["pga-tour"], focusArea: "golf-premium" },
    { q: 'LPGA sponsorship OR "official partner"', category: "deals", tags: ["lpga"], focusArea: "golf-premium" },
    { q: '"LIV Golf" sponsorship OR partnership', category: "deals", tags: ["liv-golf"], focusArea: "golf-premium" },
    { q: '(Masters OR "U.S. Open" OR "The Open Championship" OR "PGA Championship") sponsorship', category: "deals", tags: ["golf-majors"], focusArea: "golf-premium" },
    { q: 'golf hospitality sponsorship', category: "deals", tags: ["golf-hospitality"], focusArea: "golf-premium" },
    { q: 'golf ("premium event" OR "premium-event") sponsorship', category: "deals", tags: ["premium-events"], focusArea: "golf-premium" },
    { q: 'golf "tournament title sponsorship"', category: "deals", tags: ["title-sponsorship"], focusArea: "golf-premium" },
  ],
};

// Core account monitoring has its own Tier 1 lane. This Tier 3 source keeps
// four rotating league, property, athlete, and paywall-proxy queries.
const QUERY_BUDGET = 4;
const PER_QUERY_LIMIT = 1;
const FETCH_RESULT_CAP = 4;
const ROTATING_PER_RUN = QUERY_BUDGET;
const ROTATION_WINDOW_MS = 4 * 60 * 60 * 1000;

function selectQueriesForRun(atMs = Date.now()): GoogleNewsQuery[] {
  const pool = [...EXISTING_ROTATING_QUERIES, ...EXPANSION_QUERIES];
  const slot = Math.floor(atMs / ROTATION_WINDOW_MS);
  const start = (slot * ROTATING_PER_RUN) % pool.length;
  const rotating = Array.from(
    { length: Math.min(ROTATING_PER_RUN, pool.length) },
    (_, index) => pool[(start + index) % pool.length]
  );
  return rotating;
}

const ROOT = "https://news.google.com/rss/search";

function buildUrl(q: string): string {
  const params = new URLSearchParams({ q, hl: "en-US", gl: "US", ceid: "US:en" });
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

async function fetchOne(
  query: GoogleNewsQuery,
  perQueryLimit: number,
  source: string,
  logPrefix: string,
): Promise<RawItem[]> {
  let res: Response;
  try {
    res = await fetch(buildUrl(query.q), {
      headers: { "User-Agent": SOURCE_UA },
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    });
  } catch (error: unknown) {
    if (error instanceof Error && /abort|timeout/i.test(`${error.name} ${error.message}`)) {
      console.warn(`[${logPrefix}] fetch timeout after ${SOURCE_TIMEOUT_MS}ms`);
      return [];
    }
    throw error;
  }
  if (!res.ok) {
    console.warn(`[${logPrefix}] ${query.q}: HTTP ${res.status}`);
    return [];
  }
  const parsed = parser.parse(await res.text());
  const raw = parsed?.rss?.channel?.item || [];
  const items: RssItem[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return items.slice(0, perQueryLimit).map((item) => transform(item, query, source));
}

function transform(rss: RssItem, query: GoogleNewsQuery, source = "google_news"): RawItem {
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
  return {
    external_id: `gn:${rss.link || rss.guid}`,
    source,
    source_category: query.category,
    source_name: sourceName,
    url: rss.link,
    headline: String(rss.title || "").trim(),
    raw_summary: cleanDesc,
    published_at: new Date(rss.pubDate || Date.now()).toISOString(),
    tags: Array.from(new Set([
      ...query.tags,
      ...(query.focusArea ? [query.focusArea, `${FOCUS_AREA_TAG_PREFIX}${query.focusArea}`] : []),
    ])),
  };
}

export async function fetchGoogleNewsQueries(
  queries: readonly GoogleNewsQuery[],
  options: { perQueryLimit: number; source: string; logPrefix: string },
): Promise<RawItem[]> {
  if (!googleNewsRssEnabled()) return [];

  const all: RawItem[] = [];
  for (const query of queries) {
    try {
      all.push(...(await fetchOne(query, options.perQueryLimit, options.source, options.logPrefix)));
      await new Promise((resolve) => setTimeout(resolve, 250));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[${options.logPrefix}] error on "${query.q}":`, message);
    }
  }
  const seen = new Set<string>();
  return all.filter((item) => {
    if (seen.has(item.external_id)) return false;
    seen.add(item.external_id);
    return true;
  });
}

export async function fetchGoogleNews(): Promise<RawItem[]> {
  const all = await fetchGoogleNewsQueries(selectQueriesForRun(), {
    perQueryLimit: PER_QUERY_LIMIT,
    source: "google_news",
    logPrefix: "google-news",
  });
  return all.slice(0, FETCH_RESULT_CAP);
}

export const googleNewsTestHooks = {
  expansionQueries: EXPANSION_QUERIES,
  competitorQueries: COMPETITOR_QUERIES,
  rotatingPoolLength: EXISTING_ROTATING_QUERIES.length + EXPANSION_QUERIES.length,
  queryBudget: QUERY_BUDGET,
  perQueryLimit: PER_QUERY_LIMIT,
  fetchResultCap: FETCH_RESULT_CAP,
  rotationWindowMs: ROTATION_WINDOW_MS,
  selectQueriesForRun,
  transform,
};
