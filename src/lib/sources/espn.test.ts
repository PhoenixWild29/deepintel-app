import { afterEach, describe, expect, it, vi } from "vitest";
import { espnTestHooks, fetchEspn } from "./espn";

const HAPPY_XML = `<?xml version="1.0"?>
<rss><channel>
  <item>
    <title>NIL clearinghouse rejects several athlete endorsement deals</title>
    <link>https://www.espn.com/college-sports/story/_/id/1/nil-clearinghouse</link>
    <guid>espn-1</guid>
    <pubDate>Wed, 08 Jul 2026 13:00:00 GMT</pubDate>
    <description>New NIL endorsement approvals remain under review.</description>
  </item>
</channel></rss>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.ESPN_AUTH_MODE;
});

describe("espn source", () => {
  it("parses a documented RSS item into an athlete-tagged RawItem", () => {
    const items = espnTestHooks.parseEspnFeed(HAPPY_XML, espnTestHooks.feeds[0]);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      external_id: "espn:espn-1",
      source: "espn",
      source_category: "athlete",
      source_name: "ESPN Top Headlines",
      url: "https://www.espn.com/college-sports/story/_/id/1/nil-clearinghouse",
      headline: "NIL clearinghouse rejects several athlete endorsement deals",
    });
    expect(items[0].tags).toEqual(expect.arrayContaining(["espn", "athlete", "nil"]));
  });

  it("returns [] for a malformed feed", () => {
    expect(espnTestHooks.parseEspnFeed("not xml")).toEqual([]);
  });

  it("returns [] on fetch timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("aborted"), { name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(timeout)));

    await expect(fetchEspn()).resolves.toEqual([]);
  });
});
