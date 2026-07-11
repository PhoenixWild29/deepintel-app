// Public SportsPro RSS on its current sportspro.com domain; follows normal HTTP redirects.
import { createRssSource } from "./rss-source";

export const sportsProSource = createRssSource({
  source: "sportspro",
  sourceName: "SportsPro",
  feedUrl: "https://sportspro.com/feed",
  category: "deals",
  tags: ["sportspro", "sponsorship"],
  cap: 3,
});

export const fetchSportsPro = sportsProSource.fetch;
