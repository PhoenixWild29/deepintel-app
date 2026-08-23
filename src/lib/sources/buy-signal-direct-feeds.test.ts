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
  it("uses the subject-matched wire feeds and approved trade feeds", () => {
    expect(BUY_SIGNAL_DIRECT_FEEDS.map((feed) => feed.feedUrl)).toEqual([
      "https://www.prnewswire.com/rss/multicultural-latest-news/multicultural-latest-news-list.rss",
      "https://www.globenewswire.com/RssFeed/subjectcode/86-Management%20Changes/feedTitle/GlobeNewswire%20-%20Management%20Changes",
      "https://www.globenewswire.com/RssFeed/subjectcode/11-Directors%20And%20Officers/feedTitle/GlobeNewswire%20-%20Directors%20And%20Officers",
      "https://www.globenewswire.com/RssFeed/industry/5555-Media%20Agencies/feedTitle/GlobeNewswire%20-%20Industry%20News%20on%20Media%20Agencies",
      "https://www.globenewswire.com/RssFeed/subjectcode/7-Business%20Contracts/feedTitle/GlobeNewswire%20-%20Business%20Contracts",
      "https://www.globenewswire.com/RssFeed/industry/50101010-Construction/feedTitle/GlobeNewswire%20-%20Industry%20News%20on%20Construction",
      "https://www.prnewswire.com/rss/sports-latest-news/sports-latest-news-list.rss",
      "https://www.globenewswire.com/RssFeed/subjectcode/38-Sports/feedTitle/GlobeNewswire%20-%20Sports",
      "https://www.globenewswire.com/RssFeed/subjectcode/9-Company%20Announcement/feedTitle/GlobeNewswire%20-%20Company%20Announcement",
      "https://www.prnewswire.com/rss/general-business-latest-news/general-business-latest-news-list.rss",
      "https://roastbrief.us/feed/",
      "https://stadiumdb.com/rss/news",
      "https://ministryofsport.com/feed/",
      "https://brand-innovators.com/feed/",
    ]);
    expect(BUY_SIGNAL_DIRECT_FEEDS.slice(0, 10).map((feed) => feed.signalTypes)).toEqual([
      ["executive_move"],
      ["executive_move"],
      ["executive_move"],
      ["agency_change"],
      ["agency_change"],
      ["venue_project"],
      ["venue_project"],
      ["venue_project"],
      ["expansion", "sponsorship_spend"],
      ["expansion", "sponsorship_spend"],
    ]);
    expect(BUY_SIGNAL_DIRECT_FEED_ENTRY_CAP).toBe(100);
    expect(BUY_SIGNAL_DIRECT_FEEDS.some((feed) => /businesswire|news\.google/i.test(feed.feedUrl))).toBe(false);
  });

  it("returns publisher-direct feed URLs for the independent lane", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response(RSS, { status: 200, headers: { "Content-Type": "application/rss+xml" } }),
    );

    const results = await fetchBuySignalDirectFeeds();

    expect(results).toHaveLength(14);
    expect(fetchMock).toHaveBeenCalledTimes(14);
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
