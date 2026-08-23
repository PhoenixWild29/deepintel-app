import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test-anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-service-role-key";
});

import {
  getGoogleNewsRssHealth,
  googleNewsRssEnabled,
} from "./google-news-access";
import { fetchGoogleNewsQueries } from "./google-news";
import { sportsTechInvestmentsTestHooks } from "./sports-tech-investments";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google News RSS access gate", () => {
  it("fails closed unless explicitly enabled", () => {
    expect(googleNewsRssEnabled(undefined)).toBe(false);
    expect(googleNewsRssEnabled("0")).toBe(false);
    expect(googleNewsRssEnabled("true")).toBe(false);
    expect(googleNewsRssEnabled("1")).toBe(true);
  });

  it("does not issue a Google News request when disabled", async () => {
    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "0");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const items = await fetchGoogleNewsQueries([
      { q: "sports sponsorship", category: "deals", tags: ["deals"] },
    ], {
      perQueryLimit: 1,
      source: "google_news",
      logPrefix: "test",
    });

    expect(items).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("removes only Google subfeeds from sports-tech investments", () => {
    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "0");
    expect(sportsTechInvestmentsTestHooks.activeFeedUrls()).toEqual([
      "https://news.crunchbase.com/feed/",
      "https://www.sporttechie.com/feed/",
    ]);

    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "1");
    const enabledUrls = sportsTechInvestmentsTestHooks.activeFeedUrls();
    expect(enabledUrls.filter((url) => url.startsWith("https://news.google.com/rss/search")))
      .toHaveLength(7);
    expect(enabledUrls).toContain("https://news.crunchbase.com/feed/");
    expect(enabledUrls).toContain("https://www.sporttechie.com/feed/");
  });

  it("reports the disabled state and every affected lane", () => {
    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "0");
    expect(getGoogleNewsRssHealth()).toEqual({
      enabled: false,
      status: "disabled",
      env_var: "GOOGLE_NEWS_RSS_ENABLED",
      reason: "disabled by default because news.google.com robots.txt disallows /rss/search",
      affected_lanes: [
        "google_news",
        "anchor_sponsor_news",
        "focus_area_news",
        "competitor_intel_news",
        "sports_tech_investments:google_news",
        "buy_signals_news",
      ],
    });
  });
});
