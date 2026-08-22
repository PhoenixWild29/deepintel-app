export const GOOGLE_NEWS_RSS_ENV_VAR = "GOOGLE_NEWS_RSS_ENABLED";

export const GOOGLE_NEWS_RSS_DISABLED_REASON =
  "disabled by default because news.google.com robots.txt disallows /rss/search";

export const GOOGLE_NEWS_RSS_AFFECTED_LANES = [
  "google_news",
  "anchor_sponsor_news",
  "focus_area_news",
  "competitor_intel_news",
  "sports_tech_investments:google_news",
  "buy_signals_news",
] as const;

/**
 * Fail closed. Re-enable only after a compliant access route or explicit
 * permission covers the Google News RSS search endpoint.
 */
export function googleNewsRssEnabled(
  value = process.env.GOOGLE_NEWS_RSS_ENABLED,
): boolean {
  return value === "1";
}

export function getGoogleNewsRssHealth() {
  const enabled = googleNewsRssEnabled();
  return {
    enabled,
    status: enabled ? "enabled" : "disabled",
    env_var: GOOGLE_NEWS_RSS_ENV_VAR,
    reason: enabled ? null : GOOGLE_NEWS_RSS_DISABLED_REASON,
    affected_lanes: [...GOOGLE_NEWS_RSS_AFFECTED_LANES],
  };
}
