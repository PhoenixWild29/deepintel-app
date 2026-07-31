// Public MLB news RSS. The feed's known freshness lag is tolerated by design.
import { createRssSource } from "./rss-source";

export const mlbNewsSource = createRssSource({
  source: "mlb_news",
  sourceName: "MLB News",
  feedUrl: "https://www.mlb.com/feeds/news/rss.xml",
  category: "property",
  tags: ["mlb", "league-news"],
  cap: 1,
});

export const fetchMlbNews = mlbNewsSource.fetch;
