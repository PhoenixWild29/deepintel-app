// All source agents in one place. Add new ones here.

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
import type { RawItem } from "@/types";

// Each source agent returns RawItem[]. The cron route runs them in parallel,
// passes the combined output to the Reasoner for scoring, then writes to Supabase.

export const SOURCE_AGENTS: { name: string; fetch: () => Promise<RawItem[]> }[] = [
  { name: "google_news", fetch: fetchGoogleNews },
  { name: "sec_edgar", fetch: fetchSecEdgar },
  { name: "federal_register", fetch: fetchFederalRegister },
  { name: "reddit", fetch: fetchReddit },
  { name: "hackernews", fetch: fetchHackerNews },
  { name: "pr_newswire", fetch: fetchPrNewswire },
  { name: "sports_tech_investments", fetch: fetchSportsTechInvestments },
  { name: "sports_business_journal", fetch: fetchSportsBusinessJournal },
  { name: "bleacher_report", fetch: fetchBleacherReport },
  { name: "espn", fetch: fetchEspn },
  { name: "bloomberg_sports", fetch: fetchBloombergSports },
];

export async function fetchAllSources(): Promise<RawItem[]> {
  const results = await Promise.allSettled(SOURCE_AGENTS.map((s) => s.fetch()));
  const out: RawItem[] = [];
  results.forEach((r, i) => {
    const name = SOURCE_AGENTS[i].name;
    if (r.status === "fulfilled") {
      console.log(`[sources] ${name}: ${r.value.length} items`);
      out.push(...r.value);
    } else {
      console.warn(`[sources] ${name} failed:`, r.reason?.message || r.reason);
    }
  });
  return out;
}
