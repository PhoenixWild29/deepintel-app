// Dedicated Tier 1 Google News lane for competitor and capital intelligence.
// All eleven approved queries run on every four-hour refresh.

import { COMPETITOR_QUERIES, fetchGoogleNewsQueries } from "./google-news";

const PER_QUERY_LIMIT = 1;
const FETCH_RESULT_CAP = 11;

export async function fetchCompetitorIntelNews() {
  const items = await fetchGoogleNewsQueries(COMPETITOR_QUERIES, {
    perQueryLimit: PER_QUERY_LIMIT,
    source: "competitor_intel_news",
    logPrefix: "competitor-intel-news",
  });
  return items.slice(0, FETCH_RESULT_CAP);
}

export const competitorIntelNewsTestHooks = {
  queries: COMPETITOR_QUERIES,
  perQueryLimit: PER_QUERY_LIMIT,
  fetchResultCap: FETCH_RESULT_CAP,
};
