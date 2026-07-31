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

// Disabled by default after repeated connection failures from the production
// runtime. Opt-in only after the public endpoint is verified reachable again.
export function businessWireSportsEnabled(): boolean {
  return process.env.BUSINESS_WIRE_SPORTS_ENABLED === "1";
}

export async function fetchBusinessWireSports() {
  return businessWireSportsEnabled() ? businessWireSportsSource.fetch() : [];
}
