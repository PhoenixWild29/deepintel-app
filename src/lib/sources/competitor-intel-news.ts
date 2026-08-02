// Dedicated Tier 1 Google News lane for competitor and capital intelligence.
// All eleven approved queries run on every four-hour refresh.

import { COMPETITOR_QUERIES, fetchGoogleNewsQueries } from "./google-news";
import type { RawItem } from "@/types";

// A third candidate per query supplies a bounded refill pool while the source
// registry continues to admit at most 22 competitor items.
const PER_QUERY_LIMIT = 3;
const FETCH_RESULT_CAP = 33;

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

export function selectCompetitorItemsForAdmission(items: RawItem[], cap: number): RawItem[] {
  if (items.length <= cap) return items.slice();
  const newestFirst = items.slice().sort(
    (left, right) => Date.parse(right.published_at) - Date.parse(left.published_at)
  );
  const selectedIds = new Set(selectCompetitorItems(newestFirst, cap).map((item) => item.external_id));
  for (const item of newestFirst) {
    if (selectedIds.size >= cap) break;
    selectedIds.add(item.external_id);
  }
  return items.filter((item) => selectedIds.has(item.external_id));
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
  selectCompetitorItemsForAdmission,
};
