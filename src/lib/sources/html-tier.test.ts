import { describe, expect, it } from "vitest";
import { businessWireSportsSource } from "./business-wire-sports";
import { usopcSource } from "./usopc";
import { nflNewsSource } from "./nfl-news";
import { mlsNewsSource, parseMlsPartners } from "./mls-news";
import { pgaTourNewsSource } from "./pga-tour-news";
import { nascarNewsSource } from "./nascar-news";
import { ncaaNewsSource } from "./ncaa-news";
import { evaluateRobots } from "./html-index-source";

type FixtureSource = {
  config: { source: string; sourceName: string; cap: number; sponsorshipGate?: boolean };
  parse: (html: string, fetchedAtMs?: number) => Array<{ external_id: string; source: string; source_name?: string; headline: string; raw_summary: string; published_at: string }>;
};

const URLS: Record<string, (index: number) => string> = {
  business_wire_sports: (index) => `/news/home/2026071${index}/en/official-partner-${index}`,
  usopc: (index) => `/news/2026/july/1${index}/official-partner-${index}`,
  nfl_news: (index) => `/news/league-announces-official-partner-${index}`,
  pga_tour_news: (index) => `/article/news/latest/2026/07/1${index}/official-partner-${index}`,
  nascar_news: (index) => `/news-media/2026/07/1${index}/official-partner-${index}`,
  ncaa_news: (index) => `/official-partner-announcement-${index}/`,
};

const SOURCES: FixtureSource[] = [
  businessWireSportsSource,
  usopcSource,
  nflNewsSource,
  pgaTourNewsSource,
  nascarNewsSource,
  ncaaNewsSource,
];

function card(source: FixtureSource, index: number, href = URLS[source.config.source](index)): string {
  const headline = `Official partner announcement ${index}`;
  if (source.config.source === "ncaa_news") {
    return `<article><h2 class="news-hero__headline">${headline}</h2><time>July ${10 + index}, 2026</time><a href="${href}">Read More</a></article>`;
  }
  return `<article><time>July ${10 + index}, 2026</time><a href="${href}">${headline}</a><p>Sponsorship summary ${index}</p></article>`;
}

describe.each(SOURCES)("$config.source HTML source", (source) => {
  it("parses an index fixture into a normalized item", () => {
    const [item] = source.parse(card(source, 1), Date.parse("2026-07-11T18:00:00Z"));
    expect(item).toMatchObject({
      source: source.config.source,
      source_name: source.config.sourceName,
      headline: "Official partner announcement 1",
    });
    expect(item.external_id).toMatch(new RegExp(`^${source.config.source}:`));
    expect(item.published_at).toMatch(/^2026-07-/);
  });

  it("deduplicates repeated external_id values", () => {
    const duplicate = URLS[source.config.source](1);
    const items = source.parse(`${card(source, 1, duplicate)}${card(source, 2, duplicate)}`);
    expect(items).toHaveLength(1);
    expect(new Set(items.map((item) => item.external_id)).size).toBe(1);
  });

  it("enforces its per-fetcher cap", () => {
    const html = Array.from({ length: source.config.cap + 2 }, (_, index) => card(source, index)).join("");
    expect(source.parse(html)).toHaveLength(source.config.cap);
  });

  if (source.config.sponsorshipGate) {
    it("rejects index entries that miss the sponsorship keyword gate", () => {
      const href = URLS[source.config.source](1);
      const html = source.config.source === "ncaa_news"
        ? `<article><h2 class="news-hero__headline">Team posts a routine score update</h2><a href="${href}">Read More</a></article>`
        : `<article><a href="${href}">Team posts a routine score update</a><p>Final score and highlights.</p></article>`;
      expect(source.parse(html)).toEqual([]);
    });
  }
});

describe("MLS combined index and official-partner snapshot", () => {
  const newsCard = (index: number) => `<article><time>July ${10 + index}, 2026</time><a href="/news/official-partner-${index}">Official partner announcement ${index}</a></article>`;
  const partnerHtml = `<h2>Corporate Partners</h2><div><ul><li>adidas</li><li>Apple</li><li>AT&amp;T</li></ul></div><p>MLS NEXT Pro</p>`;

  it("parses news and emits a stable roster snapshot", () => {
    const items = mlsNewsSource.parse(newsCard(1), partnerHtml, Date.parse("2026-07-11T18:00:00Z"));
    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ source: "mls_news", source_name: "MLS Official Partners" });
    expect(items[1].raw_summary).toBe("adidas, Apple, AT&T");
  });

  it("deduplicates news URLs and changes the partner external_id only when the roster changes", () => {
    expect(mlsNewsSource.parse(`${newsCard(1)}${newsCard(1)}`, "")).toHaveLength(1);
    const first = parseMlsPartners(partnerHtml)[0].external_id;
    const same = parseMlsPartners(partnerHtml)[0].external_id;
    const changed = parseMlsPartners(partnerHtml.replace("Apple", "Audi"))[0].external_id;
    expect(same).toBe(first);
    expect(changed).not.toBe(first);
  });

  it("enforces the combined cap while retaining the roster snapshot", () => {
    const html = Array.from({ length: 8 }, (_, index) => newsCard(index)).join("");
    const items = mlsNewsSource.parse(html, partnerHtml);
    expect(items).toHaveLength(4);
    expect(items.some((item) => item.source_name === "MLS Official Partners")).toBe(true);
  });
});

describe("HTML source conduct controls", () => {
  it("honors longest allow rules and crawl delay", () => {
    const robots = `User-agent: *\nDisallow: /news/private\nAllow: /news/private/public\nCrawl-delay: 2`;
    expect(evaluateRobots(robots, "https://example.com/news/private/story")).toEqual({ allowed: false, crawlDelayMs: 2000 });
    expect(evaluateRobots(robots, "https://example.com/news/private/public/story")).toEqual({ allowed: true, crawlDelayMs: 2000 });
  });

  it("uses a DeepIntel-specific group ahead of the wildcard group", () => {
    const robots = `User-agent: DeepIntel\nDisallow: /\n\nUser-agent: *\nAllow: /`;
    expect(evaluateRobots(robots, "https://example.com/news").allowed).toBe(false);
  });
});
