import { createHtmlIndexSource } from "./html-index-source";

export const nascarNewsSource = createHtmlIndexSource({
  source: "nascar_news",
  sourceName: "NASCAR News",
  indexUrl: "https://www.nascar.com/news-media/",
  pathPattern: /^\/news-media\/20\d{2}\/\d{2}\/\d{2}\//i,
  cap: 3,
  priorityCategory: "deals",
  tags: ["nascar", "racing"],
  sponsorshipGate: true,
});

export const fetchNascarNews = nascarNewsSource.fetch;
