import { afterEach, describe, expect, it, vi } from "vitest";
import {
  charlotteMarketDirectTestHooks,
  fetchCharlotteMarketDirect,
  matchCharlotteHeadline,
  parseCharlotteFcIndex,
  parseHornetsIndex,
  parseKnightsIndex,
  parseOfficialFeed,
  parseSpeedwayIndex,
} from "./charlotte-market-direct";

afterEach(() => vi.restoreAllMocks());

describe("Charlotte market direct sources", () => {
  it("matches only the unchanged Charlotte query expressions", () => {
    expect(matchCharlotteHeadline("Charlotte Hornets announce sponsorship with Acme")?.tags).toEqual(["hornets"]);
    expect(matchCharlotteHeadline("Charlotte FC enters a new partnership with Acme")?.tags).toEqual(["charlotte-fc"]);
    expect(matchCharlotteHeadline("Charlotte arena sponsorship creates new inventory")?.category).toBe("property");
    expect(matchCharlotteHeadline("Charlotte FC names Acme official partner")).toBeNull();
    expect(matchCharlotteHeadline("National partnership announced by Acme")).toBeNull();
  });

  it("parses Hornets embedded index data without executing JavaScript", () => {
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: { items: [
        { type: "article", title: "Charlotte Hornets announce sponsorship with Acme", permalink: "https://www.nba.com/hornets/news/acme", date: "2026-08-20T12:00:00Z" },
        { type: "article", title: "Charlotte Hornets release schedule", permalink: "https://www.nba.com/hornets/news/schedule", date: "2026-08-20T13:00:00Z" },
      ] },
    })}</script>`;

    const [item] = parseHornetsIndex(html);
    expect(item).toMatchObject({ source: "focus_area_news", source_name: "Charlotte Hornets", url: "https://www.nba.com/hornets/news/acme" });
    expect(item.tags).toEqual(["hornets", "charlotte-market", "focus-area:charlotte-market"]);
  });

  it("keeps the dated Charlotte FC partnership, skips undated and deduplicates", () => {
    const dated = `<a href="/news/mt-olive"><h2>Mt. Olive Scores New Partnership with Charlotte FC</h2><time>17 August 2026</time></a>`;
    const html = `${dated}${dated}<a href="/news/undated">Charlotte FC announces sponsorship with Acme</a>`;

    const items = parseCharlotteFcIndex(html);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ headline: "Mt. Olive Scores New Partnership with Charlotte FC", published_at: "2026-08-17T00:00:00.000Z" });
  });

  it("parses Knights and Speedway index cards using index dates only", () => {
    const knights = `<article class="l-grid article-item article-item--article" data-content-id="acme-partnership"><h1 class="article-item__headline">Charlotte Knights announce partnership with Acme</h1><div class="article-item__contributor-date" data-date="2026-08-21T14:00:00Z">August 21, 2026</div></article>`;
    const speedway = `<ul class="style"><li><div class="date">08/22/26</div><div class="headline"><a href="/media/news/acme.html">Charlotte Motor Speedway announces sponsorship with Acme</a></div></li></ul>`;

    expect(parseKnightsIndex(knights)[0]).toMatchObject({ url: "https://www.milb.com/charlotte-knights/news/acme-partnership" });
    expect(parseSpeedwayIndex(speedway)[0]).toMatchObject({ published_at: "2026-08-22T00:00:00.000Z" });
  });

  it("parses official RSS dates and never fabricates a missing date", () => {
    const xml = `<rss><channel>
      <item><title>Charlotte Checkers announce sponsorship with Acme</title><link>https://charlottecheckers.com/articles/acme</link><pubDate>Fri, 21 Aug 2026 12:00:00 GMT</pubDate></item>
      <item><title>Charlotte Checkers announce partnership with Beta</title><link>https://charlottecheckers.com/articles/beta</link></item>
    </channel></rss>`;

    const items = parseOfficialFeed(xml, "Charlotte Checkers");

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe("https://charlottecheckers.com/articles/acme");
  });

  it("fails soft per organization and retains successful sources", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const mtOlive = `<a href="/news/mt-olive"><h2>Mt. Olive Scores New Partnership with Charlotte FC</h2><time>17 August 2026</time></a>`;
    const fetcher = vi.fn(async (url: string) => {
      if (url === charlotteMarketDirectTestHooks.endpoints.hornets) throw new Error("markup unavailable");
      return url === charlotteMarketDirectTestHooks.endpoints.charlotteFc ? mtOlive : "";
    });

    const items = await fetchCharlotteMarketDirect(fetcher);

    expect(items).toHaveLength(1);
    expect(items[0].source_name).toBe("Charlotte FC");
    expect(fetcher).toHaveBeenCalledTimes(6);
  });
});
