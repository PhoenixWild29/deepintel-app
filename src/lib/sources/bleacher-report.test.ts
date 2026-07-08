import { afterEach, describe, expect, it, vi } from "vitest";
import { bleacherReportTestHooks, fetchBleacherReport } from "./bleacher-report";

const HAPPY_XML = `<?xml version="1.0"?>
<rss><channel>
  <item>
    <title>Team signs new jersey patch sponsorship</title>
    <link>https://bleacherreport.com/articles/1-team-sponsorship</link>
    <guid>br-1</guid>
    <pubDate>Wed, 08 Jul 2026 12:00:00 GMT</pubDate>
    <description><![CDATA[The club announced a new official partner for the season.]]></description>
  </item>
</channel></rss>`;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.BLEACHER_REPORT_AUTH_MODE;
});

describe("bleacher-report source", () => {
  it("parses a public RSS item into a deal-tagged RawItem", () => {
    const items = bleacherReportTestHooks.parseBleacherReportFeed(HAPPY_XML);

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      external_id: "br:br-1",
      source: "bleacher_report",
      source_category: "deals",
      source_name: "Bleacher Report",
      url: "https://bleacherreport.com/articles/1-team-sponsorship",
      headline: "Team signs new jersey patch sponsorship",
    });
    expect(items[0].tags).toEqual(expect.arrayContaining(["bleacher-report", "deals"]));
  });

  it("returns [] for a malformed feed", () => {
    expect(bleacherReportTestHooks.parseBleacherReportFeed("not xml")).toEqual([]);
  });

  it("returns [] on fetch timeout", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const timeout = Object.assign(new Error("aborted"), { name: "AbortError" });
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(timeout)));

    await expect(fetchBleacherReport()).resolves.toEqual([]);
  });
});
