// Public SportsTravel RSS; feed-provided metadata only.
import { createRssSource } from "./rss-source";

export const sportsTravelSource = createRssSource({
  source: "sports_travel",
  sourceName: "SportsTravel",
  feedUrl: "https://sportstravelmagazine.com/feed",
  category: "property",
  tags: ["sports-travel", "venues", "events"],
  cap: 5,
});

// Disabled by default because the public feed currently returns an HTTP 403
// Cloudflare challenge. DeepIntel does not attempt to bypass that challenge.
export function sportsTravelEnabled(): boolean {
  return process.env.SPORTS_TRAVEL_ENABLED === "1";
}

export async function fetchSportsTravel() {
  return sportsTravelEnabled() ? sportsTravelSource.fetch() : [];
}
