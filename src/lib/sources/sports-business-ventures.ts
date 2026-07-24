// Public Sports Business Ventures job-board RSS. Listings provide bounded
// hiring and organization signals without accessing member-only content.
import { createRssSource } from "./rss-source";

export const sportsBusinessVenturesSource = createRssSource({
  source: "sports_business_ventures",
  sourceName: "Sports Business Ventures Job Board",
  feedUrl: "https://sportsbusinessventures.com/?feed=job_feed",
  category: "news",
  tags: ["sports-business", "hiring"],
  cap: 3,
});

export const fetchSportsBusinessVentures = sportsBusinessVenturesSource.fetch;
