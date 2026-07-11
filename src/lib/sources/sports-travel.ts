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

export const fetchSportsTravel = sportsTravelSource.fetch;
