// Official NCAA RSS. The feed is mostly governance and administrative news;
// admit its bounded items and let the Reasoner preserve honest-empty relevance.
import { createRssSource } from "./rss-source";

export const ncaaNewsSource = createRssSource({
  source: "ncaa_news",
  sourceName: "NCAA News",
  feedUrl: "https://www.ncaa.org/feed",
  category: "deals",
  tags: ["ncaa", "college-sports"],
  cap: 2,
});

export const fetchNcaaNews = ncaaNewsSource.fetch;
