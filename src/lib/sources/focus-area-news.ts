// Dedicated direct-source and Google News lane for Ryan, Dave, and Michael's
// focus areas. Google access remains independently fail-closed; compliant
// Charlotte sources keep this lane functional without changing its cap.

import type { RawItem } from "@/types";
import { FOCUS_AREA_KEYS, type FocusAreaKey } from "@/lib/focus-areas";
import {
  FOCUS_AREA_QUERY_GROUPS,
  fetchGoogleNewsQueries,
} from "./google-news";
import { fetchCharlotteMarketDirect } from "./charlotte-market-direct";
import { dedupeItems } from "./sports-source-utils";

const PER_QUERY_LIMIT = 3;
// Return a deeper, still-bounded candidate pool so central admission can
// remove stored results before spending the registry cap of 9.
const FETCH_RESULT_CAP = 27;

export function selectFocusAreaItems(
  grouped: Readonly<Record<FocusAreaKey, readonly RawItem[]>>,
  cap = FETCH_RESULT_CAP,
): RawItem[] {
  const selected: RawItem[] = [];
  const seen = new Set<string>();
  let row = 0;
  while (selected.length < cap) {
    let added = false;
    for (const focusArea of FOCUS_AREA_KEYS) {
      const item = grouped[focusArea][row];
      if (!item || seen.has(item.external_id)) continue;
      seen.add(item.external_id);
      selected.push(item);
      added = true;
      if (selected.length === cap) break;
    }
    if (!added && FOCUS_AREA_KEYS.every((focusArea) => row >= grouped[focusArea].length)) break;
    row += 1;
  }
  return selected;
}

export function selectFocusAreaItemsForAdmission(items: RawItem[], cap: number): RawItem[] {
  if (items.length <= cap) return items.slice();
  const grouped = Object.fromEntries(FOCUS_AREA_KEYS.map((focusArea) => [
    focusArea,
    items
      .filter((item) => item.tags?.includes(focusArea))
      .sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at)),
  ])) as Record<FocusAreaKey, RawItem[]>;
  const selectedIds = new Set(selectFocusAreaItems(grouped, cap).map((item) => item.external_id));
  for (const item of items
    .filter((item) => !selectedIds.has(item.external_id))
    .sort((left, right) => Date.parse(right.published_at) - Date.parse(left.published_at))) {
    if (selectedIds.size >= cap) break;
    selectedIds.add(item.external_id);
  }
  return items.filter((item) => selectedIds.has(item.external_id));
}

export async function fetchFocusAreaNews(): Promise<RawItem[]> {
  const charlotteDirect = await fetchCharlotteMarketDirect();
  const grouped = {} as Record<FocusAreaKey, RawItem[]>;
  for (const focusArea of FOCUS_AREA_KEYS) {
    grouped[focusArea] = await fetchGoogleNewsQueries(FOCUS_AREA_QUERY_GROUPS[focusArea], {
      perQueryLimit: PER_QUERY_LIMIT,
      source: "focus_area_news",
      logPrefix: `focus-area-news:${focusArea}`,
    });
  }
  grouped["charlotte-market"] = dedupeItems([
    ...charlotteDirect,
    ...grouped["charlotte-market"],
  ]);
  return selectFocusAreaItems(grouped);
}

export const focusAreaNewsTestHooks = {
  queryGroups: FOCUS_AREA_QUERY_GROUPS,
  queryCount: Object.values(FOCUS_AREA_QUERY_GROUPS).flat().length,
  perQueryLimit: PER_QUERY_LIMIT,
  fetchResultCap: FETCH_RESULT_CAP,
  selectFocusAreaItems,
  selectFocusAreaItemsForAdmission,
};
