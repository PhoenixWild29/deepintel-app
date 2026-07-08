import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchSportsBusinessJournal,
  sportsBusinessJournalTestHooks,
} from "./sports-business-journal";

const HAPPY_XML = `<?xml version="1.0"?>
<rss><channel>
  <item>
    <title>Big 12 strikes landmark Monster jersey patch sponsorship</title>
    <link>https://www.sportsbusinessjournal.com/Articles/2026/07/08/big-12-monster</link>
    <guid>sbj-1</guid>
    <pubDate>Wed, 08 Jul 2026 14:00:00 GMT</pubDate>
    <description>The conference adds a jersey patch and field-logo official partner.</description>
  </item>
</channel></rss>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.SPORTS_BUSINESS_JOURNAL_ENABLED;
  delete process.env.SPORTS_BUSINESS_JOURNAL_AUTH_MODE;
  delete process.env.SPORTS_BUSINESS_JOURNAL_FEED_URL;
});

describe("sports-business-journal source", () => {
  it("parses a licensed/public RSS item into a deal-tagged RawItem", () => {
    const items = sportsBusinessJournalTestHooks.parseSportsBusinessJournalFeed(HAPPY_XML);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      external_id: "sbj:sbj-1",
      source: "sports_business_journal",
      source_category: "deals",
      source_name: "Sports Business Journal",
      url: "https://www.sportsbusinessjournal.com/Articles/2026/07/08/big-12-monster",
      headline: "Big 12 strikes landmark Monster jersey patch sponsorship",
    });
    expect(items[0].tags).toEqual(expect.arrayContaining(["sbj", "deals", "sponsorship"]));
  });

  it("returns [] for a malformed feed", () => {
    expect(sportsBusinessJournalTestHooks.parseSportsBusinessJournalFeed("not xml")).toEqual([]);
  });

  it("returns [] on fetch timeout when explicitly enabled", async () => {
    process.env.SPORTS_BUSINESS_JOURNAL_ENABLED = "1";
    process.env.SPORTS_BUSINESS_JOURNAL_AUTH_MODE = "public-rss";
    process.env.SPORTS_BUSINESS_JOURNAL_FEED_URL = "https://example.com/sbj.rss";
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("aborted"), { name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(timeout)));

    await expect(fetchSportsBusinessJournal()).resolves.toEqual([]);
  });
});
