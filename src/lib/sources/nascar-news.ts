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

// Disabled by default after repeated HTTP 403 responses. Do not add browser
// automation or challenge bypasses; opt in only when public access works.
export function nascarNewsEnabled(): boolean {
  return process.env.NASCAR_NEWS_ENABLED === "1";
}

export async function fetchNascarNews() {
  return nascarNewsEnabled() ? nascarNewsSource.fetch() : [];
}
