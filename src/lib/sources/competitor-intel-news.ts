// Dedicated Tier 1 Google News lane for competitor and capital intelligence.
// All eleven approved queries run on every four-hour refresh.

import { COMPETITOR_QUERIES, fetchGoogleNewsQueries } from "./google-news";

const PER_QUERY_LIMIT = 2;
const FETCH_RESULT_CAP = 22;

export function selectCompetitorItems(
  items: Awaited<ReturnType<typeof fetchGoogleNewsQueries>>,
  cap = FETCH_RESULT_CAP,
) {
  const groups = COMPETITOR_QUERIES.map((query) =>
    items.filter((item) => query.tags.every((tag) => item.tags?.includes(tag)))
  );
  const selected: typeof items = [];
  const selectedIds = new Set<string>();
  for (let round = 0; selected.length < cap; round += 1) {
    let added = false;
    for (const group of groups) {
      const item = group[round];
      if (!item || selectedIds.has(item.external_id)) continue;
      selected.push(item);
      selectedIds.add(item.external_id);
      added = true;
      if (selected.length === cap) break;
    }
    if (!added) break;
  }
  return selected;
}

export async function fetchCompetitorIntelNews() {
  const items = await fetchGoogleNewsQueries(COMPETITOR_QUERIES, {
    perQueryLimit: PER_QUERY_LIMIT,
    source: "competitor_intel_news",
    logPrefix: "competitor-intel-news",
  });
  return selectCompetitorItems(items);
}

export const competitorIntelNewsTestHooks = {
  queries: COMPETITOR_QUERIES,
  perQueryLimit: PER_QUERY_LIMIT,
  fetchResultCap: FETCH_RESULT_CAP,
};
