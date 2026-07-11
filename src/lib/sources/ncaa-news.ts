import { createHtmlIndexSource } from "./html-index-source";

function heroHeadline(anchorText: string, contextHtml: string): string {
  if (!/^read more$/i.test(anchorText)) return anchorText;
  return contextHtml.match(/<h2\b[^>]*news-hero__headline[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? anchorText;
}

export const ncaaNewsSource = createHtmlIndexSource({
  source: "ncaa_news",
  sourceName: "NCAA News",
  indexUrl: "https://www.ncaa.org/news/",
  pathPattern: /^\/(?!news(?:\/|$)|sports(?:\/|$)|about(?:\/|$)|wp-)[a-z0-9][a-z0-9-]+\/?$/i,
  cap: 2,
  priorityCategory: "deals",
  tags: ["ncaa", "college-sports"],
  sponsorshipGate: true,
  headlineFromContext: heroHeadline,
});

export const fetchNcaaNews = ncaaNewsSource.fetch;
