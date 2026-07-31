// Dedicated Google News lane for Ryan, Dave, and Michael's focus areas.
// All 24 curated queries run every four-hour refresh. Results are selected
// round-robin by focus area so one busy market cannot consume the whole cap.

import type { RawItem } from "@/types";
import { FOCUS_AREA_KEYS, type FocusAreaKey } from "@/lib/focus-areas";
import {
  FOCUS_AREA_QUERY_GROUPS,
  fetchGoogleNewsQueries,
} from "./google-news";

const PER_QUERY_LIMIT = 3;
const FETCH_RESULT_CAP = 9;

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

export async function fetchFocusAreaNews(): Promise<RawItem[]> {
  const grouped = {} as Record<FocusAreaKey, RawItem[]>;
  for (const focusArea of FOCUS_AREA_KEYS) {
    grouped[focusArea] = await fetchGoogleNewsQueries(FOCUS_AREA_QUERY_GROUPS[focusArea], {
      perQueryLimit: PER_QUERY_LIMIT,
      source: "focus_area_news",
      logPrefix: `focus-area-news:${focusArea}`,
    });
  }
  return selectFocusAreaItems(grouped);
}

export const focusAreaNewsTestHooks = {
  queryGroups: FOCUS_AREA_QUERY_GROUPS,
  queryCount: Object.values(FOCUS_AREA_QUERY_GROUPS).flat().length,
  perQueryLimit: PER_QUERY_LIMIT,
  fetchResultCap: FETCH_RESULT_CAP,
  selectFocusAreaItems,
};
