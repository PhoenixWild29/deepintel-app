// Official public NBA Communications RSS; no article-page fetching.
import { createRssSource } from "./rss-source";

export const nbaPrSource = createRssSource({
  source: "nba_pr",
  sourceName: "NBA Communications",
  feedUrl: "https://pr.nba.com/feed",
  category: "property",
  tags: ["nba", "league-communications"],
  cap: 2,
});

export const fetchNbaPr = nbaPrSource.fetch;
