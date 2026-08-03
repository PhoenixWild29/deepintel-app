// Dedicated Tier 1 Google News lane for recurring-revenue anchor accounts.
// All eight core queries run on every four-hour refresh.

import { CORE_QUERIES, fetchGoogleNewsQueries } from "./google-news";

// Two candidates per query let the central admission layer refill the
// unchanged registry cap of 8 after already-stored results are removed.
const PER_QUERY_LIMIT = 2;
const FETCH_RESULT_CAP = 16;

export async function fetchAnchorSponsorNews() {
  const items = await fetchGoogleNewsQueries(CORE_QUERIES, {
    perQueryLimit: PER_QUERY_LIMIT,
    source: "anchor_sponsor_news",
    logPrefix: "anchor-sponsor-news",
  });
  return items.slice(0, FETCH_RESULT_CAP);
}

export const anchorSponsorNewsTestHooks = {
  queries: CORE_QUERIES,
  perQueryLimit: PER_QUERY_LIMIT,
  fetchResultCap: FETCH_RESULT_CAP,
};
