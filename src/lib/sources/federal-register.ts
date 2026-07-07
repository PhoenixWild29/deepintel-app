// Federal Register — free official US government API.
// Pulls recent rules + notices touching FTC, AI endorsements, sports betting, NIL.

import type { RawItem } from "@/types";

// Topical filters tuned for SportsBiz governance interests.
const QUERIES = [
  { q: "endorsement", agency: "federal-trade-commission", tag: "ftc-endorsements" },
  { q: "sports betting", agency: "", tag: "sports-betting" },
  { q: "name image likeness", agency: "", tag: "nil" },
  { q: "artificial intelligence advertising", agency: "federal-trade-commission", tag: "ai-advertising" },
];

const ROOT = "https://www.federalregister.gov/api/v1/documents.json";

interface FrDoc {
  document_number: string;
  title: string;
  abstract?: string;
  publication_date: string;
  type: string;
  agencies?: { name: string }[];
  html_url: string;
}

async function fetchOne(q: string, agency: string, tag: string): Promise<RawItem[]> {
  const params = new URLSearchParams();
  params.set("conditions[term]", q);
  params.set("conditions[publication_date][gte]", thirtyDaysAgo());
  if (agency) params.set("conditions[agencies][]", agency);
  params.set("per_page", "10");
  params.set("order", "newest");

  const url = `${ROOT}?${params.toString()}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": "DeepIntel-bot" },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e: unknown) {
    if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError" || /abort|timeout/i.test(e.message))) {
      console.warn("[federal-register] fetch timeout after 10000ms");
      return [];
    }
    throw e;
  }
  if (!res.ok) {
    console.warn(`[federal-register] ${q}: HTTP ${res.status}`);
    return [];
  }
  const data = await res.json();
  const docs: FrDoc[] = data.results || [];
  return docs.map((d) => transform(d, tag));
}

function transform(d: FrDoc, tag: string): RawItem {
  const agencies = (d.agencies || []).map((a) => a.name).join(", ") || "Federal Register";
  return {
    external_id: `fr:${d.document_number}`,
    source: "federal_register",
    source_category: "regulatory",
    source_name: agencies,
    url: d.html_url,
    headline: d.title,
    raw_summary: (d.abstract || `Type: ${d.type}.`).slice(0, 1500),
    published_at: new Date(d.publication_date).toISOString(),
    tags: [tag, "regulatory", d.type.toLowerCase().replace(/\s+/g, "-")],
  };
}

function thirtyDaysAgo(): string {
  const d = new Date();
  d.setDate(d.getDate() - 30);
  return d.toISOString().slice(0, 10);
}

export async function fetchFederalRegister(): Promise<RawItem[]> {
  const all: RawItem[] = [];
  for (const q of QUERIES) {
    try {
      const items = await fetchOne(q.q, q.agency, q.tag);
      all.push(...items);
      await new Promise((r) => setTimeout(r, 250));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[federal-register] error on "${q.q}":`, msg);
    }
  }
  // Dedup by external_id.
  const seen = new Set<string>();
  return all.filter((i) => {
    if (seen.has(i.external_id)) return false;
    seen.add(i.external_id);
    return true;
  });
}
