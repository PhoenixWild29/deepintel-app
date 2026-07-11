import { createHtmlIndexSource } from "./html-index-source";

export const businessWireSportsSource = createHtmlIndexSource({
  source: "business_wire_sports",
  sourceName: "Business Wire Sports",
  indexUrl: "https://www.businesswire.com/newsroom/industry/sports",
  pathPattern: /^\/news\/home\//i,
  cap: 5,
  priorityCategory: "news",
  tags: ["business-wire", "sports-business"],
});

export const fetchBusinessWireSports = businessWireSportsSource.fetch;
