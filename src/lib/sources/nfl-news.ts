import { createHtmlIndexSource } from "./html-index-source";

export const nflNewsSource = createHtmlIndexSource({
  source: "nfl_news",
  sourceName: "NFL News",
  indexUrl: "https://www.nfl.com/news",
  pathPattern: /^\/news\/(?!all-news(?:\/|$)|series\/)[a-z0-9-]+\/?$/i,
  cap: 3,
  priorityCategory: "deals",
  tags: ["nfl"],
  sponsorshipGate: true,
});

export const fetchNflNews = nflNewsSource.fetch;
