import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BUY_SIGNAL_DIRECT_FEEDS,
  BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP,
  fetchBuySignalDirectFeeds,
} from "./buy-signal-direct-feeds";

const RSS = `<?xml version="1.0"?><rss><channel><item>
  <title>Acme names Bright Co its agency of record</title>
  <link>https://publisher.example/acme-aor</link>
  <guid>acme-aor</guid>
  <pubDate>Sat, 22 Aug 2026 12:00:00 GMT</pubDate>
  <description>Acme appoints its new creative agency.</description>
</item></channel></rss>`;

afterEach(() => vi.restoreAllMocks());

describe("buy-signal direct feeds", () => {
  it("uses only the seven approved publisher feeds", () => {
    expect(BUY_SIGNAL_DIRECT_FEEDS.map((feed) => feed.feedUrl)).toEqual([
      "https://www.prnewswire.com/rss/news-releases-list.rss",
      "https://www.prnewswire.com/rss/sports/sports-list.rss",
      "https://www.globenewswire.com/RssFeed/subjectcode/38-Sports/feedTitle/GlobeNewswire%20-%20Sports",
      "https://roastbrief.us/feed/",
      "https://stadiumdb.com/rss/news",
      "https://ministryofsport.com/feed/",
      "https://brand-innovators.com/feed/",
    ]);
    expect(BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP).toBe(100);
    expect(BUY_SIGNAL_DIRECT_FEEDS.some((feed) => /businesswire|news\.google/i.test(feed.feedUrl))).toBe(false);
  });

  it("returns publisher-direct feed URLs for the independent lane", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(RSS, { status: 200, headers: { "Content-Type": "application/rss+xml" } }),
    );

    const results = await fetchBuySignalDirectFeeds();

    expect(results).toHaveLength(7);
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect(results.every((result) => result.items[0]?.url === "https://publisher.example/acme-aor")).toBe(true);
    expect(results.flatMap((result) => result.items).every((item) => item.source.startsWith("buy_signal_"))).toBe(true);
  });

  it("fails soft for an unavailable feed and continues the lane", async () => {
    let call = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      call += 1;
      return call === 1 ? new Response("unavailable", { status: 503 }) : new Response(RSS, { status: 200 });
    });

    const results = await fetchBuySignalDirectFeeds();

    expect(results[0].items).toEqual([]);
    expect(results.slice(1).every((result) => result.items.length === 1)).toBe(true);
  });
});
