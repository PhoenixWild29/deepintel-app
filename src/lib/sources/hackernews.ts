// Hacker News via the Algolia search API — free, no auth required.
// We fan out one request per topic, then dedup within the batch by objectID.
// All current topics are AI/agent-ecosystem signals relevant to Jason (CAIO),
// so items default to source_category "competitor". If we ever add a topic
// targeting non-competitor space, that should set its own per-topic category.

import type { RawItem } from "@/types";

interface Topic {
  query: string;
  tag: string;
  category: RawItem["source_category"];
}

const TOPICS: Topic[] = [
  { query: "Anthropic", tag: "anthropic", category: "competitor" },
  { query: "Claude", tag: "claude", category: "competitor" },
  { query: "Cursor", tag: "cursor", category: "competitor" },
  { query: "Goose", tag: "goose", category: "competitor" },
  { query: "MCP", tag: "mcp", category: "competitor" },
  { query: "agent framework", tag: "agent-framework", category: "competitor" },
  { query: "TwelveLabs", tag: "twelvelabs", category: "competitor" },
];

const PER_TOPIC_LIMIT = 15;
// Min points to be considered worth Reasoner spend. ~50 is the "likely
// front-page" threshold on HN — drops Show HN with 5 points, forum
// threads, and opinion pieces, while keeping launches/announcements
// (typical 200-500+ points). Tighten to 100 if telemetry still shows
// noise; loosen if we're missing signal.
const MIN_POINTS = 50;
const ROOT = "https://hn.algolia.com/api/v1/search_by_date";
const UA = "DeepIntel-bot/0.1 (research prototype)";

interface AlgoliaHit {
  objectID: string;
  title: string | null;
  url: string | null;
  story_text: string | null;
  author: string;
  created_at_i: number;
  num_comments: number | null;
  points: number | null;
}

interface AlgoliaResponse {
  hits: AlgoliaHit[];
  nbHits: number;
}

async function fetchOne(topic: Topic): Promise<RawItem[]> {
  const params = new URLSearchParams({
    query: topic.query,
    tags: "story",
    hitsPerPage: String(PER_TOPIC_LIMIT),
    numericFilters: `points>=${MIN_POINTS}`,
  });
  const url = `${ROOT}?${params.toString()}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": UA },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e: unknown) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || /abort|timeout/i.test(e.message))) {
      console.warn(`[hackernews] ${topic.query}: timeout after 10000ms`);
      return [];
    }
    throw e;
  }
  if (!res.ok) {
    console.warn(`[hackernews] ${topic.query}: HTTP ${res.status}`);
    return [];
  }
  const data = (await res.json()) as AlgoliaResponse;
  return (data.hits || []).map((h) => transform(h, topic));
}

function transform(hit: AlgoliaHit, topic: Topic): RawItem {
  const headline = String(hit.title || "").trim();
  const cleanText = String(hit.story_text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x?[0-9a-f]+;/gi, " ")
    .replace(/&[a-z]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  const summary =
    cleanText.length > 0
      ? cleanText.slice(0, 1500)
      : `HN story by ${hit.author}, ${hit.points || 0} points, ${hit.num_comments || 0} comments.`;

  return {
    external_id: `hn:${hit.objectID}`,
    source: "hackernews",
    source_category: topic.category,
    source_name: "Hacker News",
    url: String(hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`),
    headline,
    raw_summary: summary,
    published_at: new Date((hit.created_at_i || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
    tags: ["hackernews", topic.tag],
  };
}

export async function fetchHackerNews(): Promise<RawItem[]> {
  const all: RawItem[] = [];
  for (const topic of TOPICS) {
    try {
      const items = await fetchOne(topic);
      all.push(...items);
      // Polite pacing — Algolia is generous but no need to hammer.
      await new Promise((r) => setTimeout(r, 250));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[hackernews] error on "${topic.query}":`, msg);
    }
  }
  // Dedup by external_id within batch — same objectID can appear in
  // multiple topic queries (e.g. an item mentioning both "Claude" and "MCP").
  const seen = new Set<string>();
  return all.filter((i) => {
    if (seen.has(i.external_id)) return false;
    seen.add(i.external_id);
    return true;
  });
}
