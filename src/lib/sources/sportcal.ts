// Public Sportcal RSS. Never fetches article pages or content:encoded bodies;
// partially Premium-gated entries remain headline/summary-only.
import { createRssSource } from "./rss-source";

export const sportcalSource = createRssSource({
  source: "sportcal",
  sourceName: "Sportcal",
  feedUrl: "https://www.sportcal.com/feed",
  category: "deals",
  tags: ["sportcal", "sponsorship"],
  cap: 3,
});

export const fetchSportcal = sportcalSource.fetch;
