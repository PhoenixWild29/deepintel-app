// Public GlobeNewswire Sports subject RSS; feed-provided metadata only.
import { createRssSource } from "./rss-source";

export const globeNewswireSource = createRssSource({
  source: "globe_newswire",
  sourceName: "GlobeNewswire Sports",
  feedUrl: "https://www.globenewswire.com/RssFeed/subjectcode/38-Sports/feedTitle/GlobeNewswire%20-%20Sports",
  category: "deals",
  tags: ["globe-newswire", "sports"],
  cap: 5,
});

export const fetchGlobeNewswire = globeNewswireSource.fetch;
