// Source registry, per-source admission controls, and priority ordering.

import {
  runSourceAgents,
  type FetchAllSourcesResult,
  type SourceAgent,
} from "./source-orchestration";
import { fetchGoogleNews } from "./google-news";
import { fetchFocusAreaNews, selectFocusAreaItemsForAdmission } from "./focus-area-news";
import { fetchAnchorSponsorNews } from "./anchor-sponsor-news";
import { fetchCompetitorIntelNews, selectCompetitorItemsForAdmission } from "./competitor-intel-news";
import { fetchSecEdgar } from "./sec-edgar";
import { fetchFederalRegister } from "./federal-register";
import { fetchReddit } from "./reddit";
import { fetchHackerNews } from "./hackernews";
import { fetchPrNewswire } from "./pr-newswire";
import { fetchSportsTechInvestments } from "./sports-tech-investments";
import { fetchSportsBusinessJournal } from "./sports-business-journal";
import { fetchBleacherReport } from "./bleacher-report";
import { fetchEspn } from "./espn";
import { fetchBloombergSports } from "./bloomberg-sports";
import { fetchGlobeNewswire } from "./globe-newswire";
import { fetchSportico } from "./sportico";
import { fetchFrontOfficeSports } from "./front-office-sports";
import { fetchSportsPro } from "./sportspro";
import { fetchSportsTravel, sportsTravelEnabled } from "./sports-travel";
import { fetchSportcal } from "./sportcal";
import { fetchNbaPr } from "./nba-pr";
import { fetchMlbNews } from "./mlb-news";
import { fetchFormulaOne } from "./formula-one";
import { businessWireSportsEnabled, fetchBusinessWireSports } from "./business-wire-sports";
import { fetchUsopc } from "./usopc";
import { fetchNflNews } from "./nfl-news";
import { fetchMlsNews } from "./mls-news";
import { fetchPgaTourNews } from "./pga-tour-news";
import { fetchNascarNews, nascarNewsEnabled } from "./nascar-news";
import { fetchNcaaNews } from "./ncaa-news";
import { fetchSportsBusinessVentures } from "./sports-business-ventures";
import { fetchSportsTechX } from "./sportstechx";
import { isSportsBusinessRelevant } from "./relevance-filter";
import {
  GOOGLE_NEWS_RSS_DISABLED_REASON,
  googleNewsRssEnabled,
} from "./google-news-access";

export { runSourceAgents } from "./source-orchestration";
export type {
  FetchAllSourcesResult,
  SourceAgent,
  SourcePriorityTier,
  SourceRunCount,
} from "./source-orchestration";

// Tier 1 is admitted first. Sources within a tier are round-robined, then the
// Reasoner applies its explicit tier reservations to the admitted metadata.
export const SOURCE_AGENTS: SourceAgent[] = [
  {
    name: "focus_area_news",
    fetch: fetchFocusAreaNews,
    cap: 9,
    priority: 1,
    selectForAdmission: selectFocusAreaItemsForAdmission,
    enabled: googleNewsRssEnabled,
    disabledReason: GOOGLE_NEWS_RSS_DISABLED_REASON,
  },
  {
    name: "anchor_sponsor_news",
    fetch: fetchAnchorSponsorNews,
    cap: 8,
    priority: 1,
    enabled: googleNewsRssEnabled,
    disabledReason: GOOGLE_NEWS_RSS_DISABLED_REASON,
  },
  {
    name: "competitor_intel_news",
    fetch: fetchCompetitorIntelNews,
    cap: 22,
    priority: 1,
    selectForAdmission: selectCompetitorItemsForAdmission,
    enabled: googleNewsRssEnabled,
    disabledReason: GOOGLE_NEWS_RSS_DISABLED_REASON,
  },
  {
    name: "sports_business_journal",
    fetch: fetchSportsBusinessJournal,
    cap: 3,
    priority: 1,
    enabled: () => process.env.SPORTS_BUSINESS_JOURNAL_ENABLED === "1",
    disabledReason: "requires a business-supplied licensed feed URL",
  },
  {
    name: "business_wire_sports",
    fetch: fetchBusinessWireSports,
    cap: 5,
    priority: 1,
    filter: isSportsBusinessRelevant,
    enabled: businessWireSportsEnabled,
    disabledReason: "disabled by default after repeated connection failures",
  },
  { name: "sec_edgar", fetch: fetchSecEdgar, cap: 5, priority: 2 },
  { name: "pga_tour_news", fetch: fetchPgaTourNews, cap: 5, priority: 2, filter: isSportsBusinessRelevant },
  { name: "sportspro", fetch: fetchSportsPro, cap: 5, priority: 2 },
  { name: "sports_business_ventures", fetch: fetchSportsBusinessVentures, cap: 2, priority: 2 },
  {
    name: "sports_travel",
    fetch: fetchSportsTravel,
    cap: 5,
    priority: 2,
    enabled: sportsTravelEnabled,
    disabledReason: "disabled by default after an HTTP 403 Cloudflare challenge",
  },
  { name: "front_office_sports", fetch: fetchFrontOfficeSports, cap: 5, priority: 2 },
  { name: "sportico", fetch: fetchSportico, cap: 5, priority: 2 },
  { name: "bloomberg_sports", fetch: fetchBloombergSports, cap: 5, priority: 2 },
  { name: "sportstechx", fetch: fetchSportsTechX, cap: 5, priority: 2 },
  { name: "sportcal", fetch: fetchSportcal, cap: 3, priority: 2 },
  { name: "usopc", fetch: fetchUsopc, cap: 3, priority: 2 },
  { name: "sports_tech_investments", fetch: fetchSportsTechInvestments, cap: 3, priority: 2 },
  { name: "federal_register", fetch: fetchFederalRegister, cap: 3, priority: 2 },
  { name: "nfl_news", fetch: fetchNflNews, cap: 3, priority: 2, filter: isSportsBusinessRelevant },
  { name: "mls_news", fetch: fetchMlsNews, cap: 4, priority: 2, filter: isSportsBusinessRelevant },
  {
    name: "nascar_news",
    fetch: fetchNascarNews,
    cap: 3,
    priority: 2,
    filter: isSportsBusinessRelevant,
    enabled: nascarNewsEnabled,
    disabledReason: "disabled by default after repeated HTTP 403 responses",
  },

  {
    name: "google_news",
    fetch: fetchGoogleNews,
    cap: 5,
    priority: 3,
    enabled: googleNewsRssEnabled,
    disabledReason: GOOGLE_NEWS_RSS_DISABLED_REASON,
  },
  { name: "ncaa_news", fetch: fetchNcaaNews, cap: 2, priority: 3, filter: isSportsBusinessRelevant },
  { name: "globe_newswire", fetch: fetchGlobeNewswire, cap: 2, priority: 3, filter: isSportsBusinessRelevant },
  { name: "pr_newswire", fetch: fetchPrNewswire, cap: 2, priority: 3, filter: isSportsBusinessRelevant },
  { name: "nba_pr", fetch: fetchNbaPr, cap: 2, priority: 3 },
  { name: "mlb_news", fetch: fetchMlbNews, cap: 1, priority: 3, filter: isSportsBusinessRelevant },
  { name: "formula_one", fetch: fetchFormulaOne, cap: 1, priority: 3, filter: isSportsBusinessRelevant },
  { name: "reddit", fetch: fetchReddit, cap: 3, priority: 3 },
  { name: "hackernews", fetch: fetchHackerNews, cap: 1, priority: 3 },
  { name: "bleacher_report", fetch: fetchBleacherReport, cap: 1, priority: 3, filter: isSportsBusinessRelevant },
  { name: "espn", fetch: fetchEspn, cap: 1, priority: 3, filter: isSportsBusinessRelevant },
];

export function fetchAllSources(): Promise<FetchAllSourcesResult> {
  return runSourceAgents(SOURCE_AGENTS);
}
