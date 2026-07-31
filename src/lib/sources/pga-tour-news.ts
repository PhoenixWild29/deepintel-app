import { createHtmlIndexSource } from "./html-index-source";

export const pgaTourNewsSource = createHtmlIndexSource({
  source: "pga_tour_news",
  sourceName: "PGA TOUR News",
  indexUrl: "https://www.pgatour.com/news",
  pathPattern: /^\/article\/news\//i,
  cap: 5,
  priorityCategory: "deals",
  tags: ["pga-tour", "golf"],
  sponsorshipGate: true,
});

export const fetchPgaTourNews = pgaTourNewsSource.fetch;
