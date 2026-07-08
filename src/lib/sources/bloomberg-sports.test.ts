import { afterEach, describe, expect, it, vi } from "vitest";
import { bloombergSportsTestHooks, fetchBloombergSports } from "./bloomberg-sports";

const HAPPY_XML = `<?xml version="1.0"?>
<rss><channel>
  <item>
    <title>LeBron's Exit, Tech-Driven Leagues, Rise of Pro Flag Football</title>
    <link>https://www.bloomberg.com/audio/shows/business-of-sports</link>
    <guid>episode-1</guid>
    <pubDate>Fri, 03 Jul 2026 10:00:00 GMT</pubDate>
    <itunes:summary>Mike McCarley discusses TMRW Sports, TGL, fan engagement technology, and high-tech sports ventures.</itunes:summary>
  </item>
</channel></rss>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.BLOOMBERG_SPORTS_AUTH_MODE;
});

describe("bloomberg-sports source", () => {
  it("parses a public podcast RSS item into an investment-tagged RawItem", () => {
    const items = bloombergSportsTestHooks.parseBloombergSportsFeed(HAPPY_XML);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      external_id: "bloomberg_sports:episode-1",
      source: "bloomberg_sports",
      source_category: "investment",
      source_name: "Bloomberg Business of Sports",
      url: "https://www.bloomberg.com/audio/shows/business-of-sports",
      headline: "LeBron's Exit, Tech-Driven Leagues, Rise of Pro Flag Football",
    });
    expect(items[0].tags).toEqual(expect.arrayContaining(["bloomberg", "sports-business", "podcast"]));
  });

  it("returns [] for a malformed feed", () => {
    expect(bloombergSportsTestHooks.parseBloombergSportsFeed("not xml")).toEqual([]);
  });

  it("returns [] on fetch timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("aborted"), { name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(timeout)));

    await expect(fetchBloombergSports()).resolves.toEqual([]);
  });
});
