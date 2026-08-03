import type { RawItem } from "@/types";

// Signals that are commercial enough to stand on their own, even when a
// wire headline omits the league or property name.
const DIRECT_SPORTS_BUSINESS_SIGNAL =
  /(^|[^A-Za-z0-9])(?:sponsor(?:ship|ed|ing|s)?|naming\s+rights|official\s+partner|jersey\s+patch|kit\s+deal|rights\s+deal|rights\s+holder|media\s+rights|broadcast\s+rights|activation|brand\s+ambassador|title\s+sponsor(?:ship)?|presenting\s+sponsor|marketing\s+partnership|sponsorship\s+renewal)(?=$|[^A-Za-z0-9])/i;

// Broader business language is relevant only when a tracked sports property
// is also present. This keeps "NFL Top 100" roster news out while retaining
// headlines such as "NBA signs multi-year partnership".
const SPORTS_BUSINESS_CONTEXT =
  /(^|[^A-Za-z0-9])(?:partnership|endorsement|CMO|chief\s+marketing\s+officer|multi-year\s+deal|commercial|marketing|revenue|valuation|investment|acquisition|ownership|expansion|licensing|merchandising|hospitality|ticketing|venue)(?=$|[^A-Za-z0-9])/i;

const TRACKED_PROPERTY =
  /(^|[^A-Za-z0-9])(?:PGA\s+TOUR|LPGA|LIV\s+Golf|NFL|NBA|WNBA|MLB|MLS|NHL|NWSL|NCAA|Formula\s+(?:One|1)|F1|NASCAR|USOPC|Olympic(?:s)?|Premier\s+League|College\s+Football\s+Playoff|ACC|SEC|Big\s+Ten|Big\s+12|FIFA|UEFA|UFC|WWE)(?=$|[^A-Za-z0-9])/i;

export function isSportsBusinessRelevant(item: Pick<RawItem, "headline" | "raw_summary">): boolean {
  const text = `${item.headline} ${item.raw_summary}`;
  return DIRECT_SPORTS_BUSINESS_SIGNAL.test(text) ||
    (TRACKED_PROPERTY.test(text) && SPORTS_BUSINESS_CONTEXT.test(text));
}
