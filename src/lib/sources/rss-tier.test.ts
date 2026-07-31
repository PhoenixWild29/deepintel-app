import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { globeNewswireSource } from "./globe-newswire";
import { sporticoSource } from "./sportico";
import { frontOfficeSportsSource } from "./front-office-sports";
import { sportsProSource } from "./sportspro";
import { sportsTravelSource } from "./sports-travel";
import { sportcalSource } from "./sportcal";
import { nbaPrSource } from "./nba-pr";
import { mlbNewsSource } from "./mlb-news";
import { formulaOneSource } from "./formula-one";
import { ncaaNewsSource } from "./ncaa-news";

const SOURCES = [
  globeNewswireSource,
  sporticoSource,
  frontOfficeSportsSource,
  sportsProSource,
  sportsTravelSource,
  sportcalSource,
  nbaPrSource,
  mlbNewsSource,
  formulaOneSource,
  ncaaNewsSource,
];

const FIXTURE_NAMES: Record<string, string> = {
  globe_newswire: "globe-newswire.xml",
  sportico: "sportico.xml",
  front_office_sports: "front-office-sports.xml",
  sportspro: "sportspro.xml",
  sports_travel: "sports-travel.xml",
  sportcal: "sportcal.xml",
  nba_pr: "nba-pr.xml",
  mlb_news: "mlb-news.xml",
  formula_one: "formula-one.xml",
  ncaa_news: "ncaa-news.xml",
};

function rssItems(items: string): string {
  return `<?xml version="1.0"?><rss xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>${items}</channel></rss>`;
}

function item(index: number, guid = `fixture-${index}`): string {
  return `<item>
    <title>Official partner announcement ${index}</title>
    <link>https://example.com/story-${index}?utm_source=test</link>
    <guid>${guid}</guid>
    <pubDate>Fri, 10 Jul 2026 12:00:00 GMT</pubDate>
    <description>Feed summary ${index}</description>
    <content:encoded>Premium article body ${index}</content:encoded>
  </item>`;
}

describe.each(SOURCES)("$config.source RSS source", (source) => {
  it("parses its captured public-feed fixture", () => {
    const fixture = readFileSync(join(process.cwd(), "src", "lib", "sources", "__fixtures__", "rss-live", FIXTURE_NAMES[source.config.source]), "utf8");
    const [parsed] = source.parse(fixture, Date.parse("2026-07-11T19:00:00.000Z"));

    expect(parsed).toMatchObject({
      source: source.config.source,
      source_name: source.config.sourceName,
      source_category: source.config.category,
    });
    expect(parsed.external_id).toMatch(new RegExp(`^${source.config.source}:`));
    expect(parsed.headline.length).toBeGreaterThan(5);
    expect(parsed.raw_summary.length).toBeGreaterThan(5);
    expect(Number.isNaN(Date.parse(parsed.published_at))).toBe(false);
  });

  it("parses its fixture into the configured RawItem shape", () => {
    const [parsed] = source.parse(rssItems(item(1)));

    expect(parsed).toMatchObject({
      external_id: `${source.config.source}:fixture-1`,
      source: source.config.source,
      source_name: source.config.sourceName,
      source_category: source.config.category,
      headline: "Official partner announcement 1",
      raw_summary: "Feed summary 1",
      published_at: "2026-07-10T12:00:00.000Z",
    });
    expect(parsed.raw_summary).not.toContain("Premium article body");
  });

  it("deduplicates repeated external_id values", () => {
    const parsed = source.parse(rssItems(`${item(1, "same-guid")}${item(2, "same-guid")}`));

    expect(parsed).toHaveLength(1);
    expect(new Set(parsed.map((entry) => entry.external_id)).size).toBe(1);
  });

  it("enforces its per-fetcher item cap", () => {
    const fixture = Array.from({ length: source.config.cap + 2 }, (_, index) => item(index)).join("");

    expect(source.parse(rssItems(fixture))).toHaveLength(source.config.cap);
  });
});

it("uses fetch time for Formula 1 entries without pubDate", () => {
  const fetchedAt = Date.parse("2026-07-10T15:30:00.000Z");
  const xml = rssItems(`
    <item><title>Formula 1 partner update</title><link>https://formula1.com/update</link><guid>f1-1</guid><description>Summary</description></item>
  `);

  expect(formulaOneSource.parse(xml, fetchedAt)[0].published_at).toBe("2026-07-10T15:30:00.000Z");
});

it("admits bounded NCAA RSS items for Reasoner relevance judgment", () => {
  const fixture = readFileSync(
    join(process.cwd(), "src", "lib", "sources", "__fixtures__", "rss-live", "ncaa-news.xml"),
    "utf8",
  );
  const parsed = ncaaNewsSource.parse(fixture);

  expect(parsed).toHaveLength(2);
  expect(parsed[0].headline).toContain("official championship partner");
  expect(parsed[1].headline).toContain("administrative rule update");
});
