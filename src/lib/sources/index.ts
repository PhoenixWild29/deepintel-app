// Source registry, per-source admission controls, and priority ordering.

import {
  runSourceAgents,
  type FetchAllSourcesResult,
  type SourceAgent,
} from "./source-orchestration";
import { fetchGoogleNews } from "./google-news";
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
import { fetchSportsTravel } from "./sports-travel";
import { fetchSportcal } from "./sportcal";
import { fetchNbaPr } from "./nba-pr";
import { fetchMlbNews } from "./mlb-news";
import { fetchFormulaOne } from "./formula-one";
import { fetchBusinessWireSports } from "./business-wire-sports";
import { fetchUsopc } from "./usopc";
import { fetchNflNews } from "./nfl-news";
import { fetchMlsNews } from "./mls-news";
import { fetchPgaTourNews } from "./pga-tour-news";
import { fetchNascarNews } from "./nascar-news";
import { fetchNcaaNews } from "./ncaa-news";
import { fetchSportsBusinessVentures } from "./sports-business-ventures";
import { fetchSportsTechX } from "./sportstechx";

export { runSourceAgents } from "./source-orchestration";
export type {
  FetchAllSourcesResult,
  SourceAgent,
  SourcePriorityTier,
  SourceRunCount,
} from "./source-orchestration";

// Tier 1 is admitted first. Sources within a tier are round-robined so one
// publisher cannot monopolize the unchanged 30-item Reasoner budget.
export const SOURCE_AGENTS: SourceAgent[] = [
  { name: "globe_newswire", fetch: fetchGlobeNewswire, cap: 5, priority: 1 },
  { name: "sportcal", fetch: fetchSportcal, cap: 3, priority: 1 },
  { name: "pr_newswire", fetch: fetchPrNewswire, cap: 5, priority: 1 },
  { name: "nba_pr", fetch: fetchNbaPr, cap: 5, priority: 1 },
  { name: "sec_edgar", fetch: fetchSecEdgar, cap: 5, priority: 1 },
  { name: "sports_business_journal", fetch: fetchSportsBusinessJournal, cap: 3, priority: 1 },
  { name: "business_wire_sports", fetch: fetchBusinessWireSports, cap: 5, priority: 1 },
  { name: "usopc", fetch: fetchUsopc, cap: 3, priority: 1 },

  { name: "sportspro", fetch: fetchSportsPro, cap: 3, priority: 2 },
  { name: "sports_travel", fetch: fetchSportsTravel, cap: 5, priority: 2 },
  { name: "front_office_sports", fetch: fetchFrontOfficeSports, cap: 3, priority: 2 },
  { name: "sportico", fetch: fetchSportico, cap: 3, priority: 2 },
  { name: "sports_tech_investments", fetch: fetchSportsTechInvestments, cap: 3, priority: 2 },
  { name: "federal_register", fetch: fetchFederalRegister, cap: 3, priority: 2 },
  { name: "bloomberg_sports", fetch: fetchBloombergSports, cap: 3, priority: 2 },
  { name: "nfl_news", fetch: fetchNflNews, cap: 3, priority: 2 },
  { name: "mls_news", fetch: fetchMlsNews, cap: 4, priority: 2 },
  { name: "pga_tour_news", fetch: fetchPgaTourNews, cap: 3, priority: 2 },
  { name: "nascar_news", fetch: fetchNascarNews, cap: 3, priority: 2 },
  { name: "sports_business_ventures", fetch: fetchSportsBusinessVentures, cap: 3, priority: 2 },
  { name: "sportstechx", fetch: fetchSportsTechX, cap: 3, priority: 2 },

  { name: "google_news", fetch: fetchGoogleNews, cap: 5, priority: 3 },
  { name: "mlb_news", fetch: fetchMlbNews, cap: 3, priority: 3 },
  { name: "formula_one", fetch: fetchFormulaOne, cap: 3, priority: 3 },
  { name: "reddit", fetch: fetchReddit, cap: 3, priority: 3 },
  { name: "hackernews", fetch: fetchHackerNews, cap: 3, priority: 3 },
  { name: "bleacher_report", fetch: fetchBleacherReport, cap: 3, priority: 3 },
  { name: "espn", fetch: fetchEspn, cap: 3, priority: 3 },
  { name: "ncaa_news", fetch: fetchNcaaNews, cap: 2, priority: 3 },
];

export function fetchAllSources(): Promise<FetchAllSourcesResult> {
  return runSourceAgents(SOURCE_AGENTS);
}
