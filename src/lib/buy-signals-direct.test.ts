import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";

const mocks = vi.hoisted(() => ({
  fetchGoogle: vi.fn(),
  fetchDirect: vi.fn(),
}));

vi.mock("@/lib/sources/google-news", () => ({ fetchGoogleNewsQueries: mocks.fetchGoogle }));
vi.mock("@/lib/sources/sec-edgar", () => ({
  SEC_EDGAR_COMPANIES: [],
  SEC_EDGAR_USER_AGENT: "test-agent",
  fetchSecSubmissions: vi.fn(),
}));
vi.mock("@/lib/sources/buy-signal-direct-feeds", () => ({
  fetchBuySignalDirectFeeds: mocks.fetchDirect,
}));

import {
  BUY_SIGNALS_MAX_PER_RUN,
  BUY_SIGNALS_PER_TYPE_CAP,
  runBuySignals,
} from "@/lib/buy-signals";

const directItem: RawItem = {
  external_id: "buy_signal_stadiumdb:venue-1",
  source: "buy_signal_stadiumdb",
  source_category: "news",
  source_name: "StadiumDB",
  url: "https://stadiumdb.com/news/new-arena",
  headline: "Metro Arena renovation and expansion approved",
  raw_summary: "Construction on the stadium expansion begins this year.",
  published_at: "2026-08-22T12:00:00.000Z",
};

beforeEach(() => {
  mocks.fetchGoogle.mockResolvedValue([]);
  mocks.fetchDirect.mockResolvedValue([{
    key: "stadiumdb",
    sourceName: "StadiumDB",
    feedUrl: "https://stadiumdb.com/rss/news",
    items: [directItem],
  }]);
});

describe("buy-signals direct-feed pipeline", () => {
  it("selects a direct-feed candidate and preserves its publisher URL", async () => {
    const result = await runBuySignals({ persist: false, now: new Date("2026-08-23T12:00:00.000Z") });

    expect(result.signals).toHaveLength(1);
    expect(result.signals[0]).toMatchObject({
      signal_type: "venue_project",
      source_name: "StadiumDB",
      source_url: "https://stadiumdb.com/news/new-arena",
    });
    expect(result.query_yields["direct:stadiumdb"]).toEqual({ fetched: 1, qualifying: 1 });
    expect(result.fetched).toBe(1);
    expect(result.detected).toBe(1);
  });

  it("does not alter the independent selection limits", () => {
    expect(BUY_SIGNALS_PER_TYPE_CAP).toBe(6);
    expect(BUY_SIGNALS_MAX_PER_RUN).toBe(42);
  });

  it("evaluates a subject feed only against its mapped signal types", async () => {
    mocks.fetchDirect.mockResolvedValueOnce([{
      key: "management-changes",
      sourceName: "GlobeNewswire Management Changes",
      feedUrl: "https://www.globenewswire.com/management-changes",
      signalTypes: ["executive_move"],
      items: [directItem],
    }]);

    const result = await runBuySignals({ persist: false, now: new Date("2026-08-23T12:00:00.000Z") });

    expect(result.signals).toEqual([]);
    expect(result.query_yields["direct:management-changes"]).toEqual({ fetched: 1, qualifying: 0 });
  });
});
