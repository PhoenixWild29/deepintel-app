// Public Sportico WordPress RSS; no article-page or premium-content fetching.
import { createRssSource } from "./rss-source";

export const sporticoSource = createRssSource({
  source: "sportico",
  sourceName: "Sportico",
  feedUrl: "https://sportico.com/feed",
  category: "news",
  tags: ["sportico", "sports-business"],
  cap: 5,
});

export const fetchSportico = sporticoSource.fetch;
