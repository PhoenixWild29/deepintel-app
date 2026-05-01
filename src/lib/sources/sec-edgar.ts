// SEC EDGAR — free public API for US-listed companies.
// Pulls recent 8-K (material event) and 10-Q (quarterly) filings for our anchor sponsors.

import type { RawItem } from "@/types";

// EDGAR Central Index Key (CIK) for each anchor public company.
const COMPANIES: { name: string; cik: string; tag: string }[] = [
  { name: "Wells Fargo & Company",     cik: "0000072971", tag: "wells-fargo" },
  { name: "Prudential Financial",       cik: "0001137774", tag: "prudential" },
  { name: "Amazon.com (AWS parent)",    cik: "0001018724", tag: "aws" },
  { name: "HSBC Holdings",              cik: "0001089113", tag: "hsbc" },
  { name: "UnitedHealth Group",         cik: "0000731766", tag: "unitedhealth" },
];

// EDGAR requires a User-Agent with contact info per their fair-use policy.
const UA = "DeepIntel research-prototype contact@example.com";

interface Recent {
  accessionNumber: string[];
  filingDate: string[];
  reportDate: string[];
  form: string[];
  primaryDocument: string[];
  primaryDocDescription: string[];
}

async function fetchSubmissions(cik: string): Promise<Recent | null> {
  const url = `https://data.sec.gov/submissions/CIK${cik}.json`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) {
    console.warn(`[sec-edgar] ${cik}: HTTP ${res.status}`);
    return null;
  }
  const data = await res.json();
  return data?.filings?.recent || null;
}

const KEEP_FORMS = new Set(["8-K", "10-Q", "10-K", "DEF 14A"]);
const LOOKBACK_DAYS = 30;

export async function fetchSecEdgar(): Promise<RawItem[]> {
  const out: RawItem[] = [];
  const cutoff = Date.now() - LOOKBACK_DAYS * 86400 * 1000;

  for (const co of COMPANIES) {
    try {
      const recent = await fetchSubmissions(co.cik);
      if (!recent) continue;

      const n = recent.form.length;
      for (let i = 0; i < n; i++) {
        const form = recent.form[i];
        if (!KEEP_FORMS.has(form)) continue;
        const filed = new Date(recent.filingDate[i]).getTime();
        if (filed < cutoff) continue;

        const acc = recent.accessionNumber[i];
        const accNoDashes = acc.replace(/-/g, "");
        const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${co.cik}&type=${form}&dateb=&owner=include&count=10`;
        // More direct: link to the filing index
        const directUrl = `https://www.sec.gov/Archives/edgar/data/${parseInt(co.cik, 10)}/${accNoDashes}/${recent.primaryDocument[i]}`;

        out.push({
          external_id: `edgar:${acc}`,
          source: "sec_edgar",
          source_category: "client",
          source_name: "SEC EDGAR",
          url: directUrl,
          headline: `${co.name} files ${form} (${recent.primaryDocDescription[i] || "filing"})`,
          raw_summary: `Filed ${recent.filingDate[i]} for period ${recent.reportDate[i] || "n/a"}. ${form} = ${formDesc(form)}.`,
          published_at: new Date(recent.filingDate[i]).toISOString(),
          tags: [co.tag, "edgar", form.toLowerCase()],
        });
      }
      // Rate-limit politely.
      await new Promise((r) => setTimeout(r, 250));
    } catch (e: any) {
      console.warn(`[sec-edgar] ${co.name}:`, e.message);
    }
  }

  return out;
}

function formDesc(form: string): string {
  switch (form) {
    case "8-K": return "material event disclosure";
    case "10-Q": return "quarterly report";
    case "10-K": return "annual report";
    case "DEF 14A": return "proxy statement";
    default: return form;
  }
}
