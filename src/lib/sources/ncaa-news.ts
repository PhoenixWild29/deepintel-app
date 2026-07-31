// Official NCAA RSS. The feed is mostly governance and administrative news,
// so retain the existing sponsorship keyword gate before Reasoner admission.
import { SPONSORSHIP_KEYWORDS } from "./html-index-source";
import { createRssSource } from "./rss-source";

const feed = createRssSource({
  source: "ncaa_news",
  sourceName: "NCAA News",
  feedUrl: "https://www.ncaa.org/feed",
  category: "deals",
  tags: ["ncaa", "college-sports"],
  cap: 10,
});

function sponsorshipItems(items: ReturnType<typeof feed.parse>) {
  return items
    .filter((item) => SPONSORSHIP_KEYWORDS.test(`${item.headline} ${item.raw_summary}`))
    .slice(0, 2);
}

export const ncaaNewsSource = {
  config: { ...feed.config, cap: 2, sponsorshipGate: true },
  parse: (xml: string, fetchedAtMs = Date.now()) => sponsorshipItems(feed.parse(xml, fetchedAtMs)),
  fetch: async () => sponsorshipItems(await feed.fetch()),
};

export const fetchNcaaNews = ncaaNewsSource.fetch;
