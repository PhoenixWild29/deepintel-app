// Public Front Office Sports WordPress RSS; feed-provided metadata only.
import { createRssSource } from "./rss-source";

export const frontOfficeSportsSource = createRssSource({
  source: "front_office_sports",
  sourceName: "Front Office Sports",
  feedUrl: "https://frontofficesports.com/feed",
  category: "news",
  tags: ["front-office-sports", "sports-business"],
  cap: 3,
});

export const fetchFrontOfficeSports = frontOfficeSportsSource.fetch;
