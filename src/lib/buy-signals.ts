import { createHash } from "node:crypto";
import type { RawItem } from "@/types";
import {
  fetchGoogleNewsQueries,
  type GoogleNewsQuery,
} from "@/lib/sources/google-news";
import {
  SEC_EDGAR_COMPANIES,
  SEC_EDGAR_USER_AGENT,
  fetchSecSubmissions,
} from "@/lib/sources/sec-edgar";
import { fetchBuySignalDirectFeeds } from "@/lib/sources/buy-signal-direct-feeds";
import {
  addResolutionMetric,
  emptyOrganizationResolutionMetrics,
  loadOrganizationRegistry,
  normalizeOrganizationName,
  resolveCanonicalOrganization,
  type OrganizationCandidate,
  type OrganizationResolutionContext,
  type OrganizationResolutionMetrics,
} from "@/lib/organization-resolver";

export const BUY_SIGNAL_TYPES = [
  "executive_move",
  "venue_project",
  "budget_increase",
  "filing_mention",
  "agency_change",
  "product_launch",
  "expansion",
] as const;

export type BuySignalType = typeof BUY_SIGNAL_TYPES[number];

export interface BuySignalQuery extends GoogleNewsQuery {
  key: string;
  signalType: Exclude<BuySignalType, "filing_mention">;
}

export const BUY_SIGNAL_QUERIES: readonly BuySignalQuery[] = [
  {
    key: "executive-commercial-leadership",
    signalType: "executive_move",
    q: '("chief marketing officer" OR CMO OR "chief commercial officer" OR "head of partnerships") (appointed OR named OR hired OR joins)',
    category: "news",
    tags: ["buy-signal", "signal-type:executive_move"],
  },
  {
    key: "executive-marketing-leadership",
    signalType: "executive_move",
    q: '("VP of marketing" OR "SVP marketing" OR "marketing executive") (appointed OR named OR hired OR joins)',
    category: "news",
    tags: ["buy-signal", "signal-type:executive_move"],
  },
  {
    key: "venue-renovation-construction",
    signalType: "venue_project",
    q: '(stadium OR arena) (renovation OR expansion OR "new construction" OR groundbreaking)',
    category: "property",
    tags: ["buy-signal", "signal-type:venue_project"],
  },
  {
    key: "venue-new-project",
    signalType: "venue_project",
    q: '("new stadium" OR "new arena") (approved OR plans OR construction OR opens)',
    category: "property",
    tags: ["buy-signal", "signal-type:venue_project"],
  },
  {
    key: "budget-marketing-advertising",
    signalType: "budget_increase",
    q: '("marketing budget" OR "advertising spend") (increase OR increased OR raises OR boosted)',
    category: "deals",
    tags: ["buy-signal", "signal-type:budget_increase"],
  },
  {
    key: "budget-ad-spend",
    signalType: "budget_increase",
    q: '("increase ad spend" OR "increased ad spend" OR "increased marketing spend" OR "boost marketing budget") company OR brand',
    category: "deals",
    tags: ["buy-signal", "signal-type:budget_increase"],
  },
  {
    key: "agency-of-record",
    signalType: "agency_change",
    q: '("agency of record" OR AOR) (appoints OR names OR selects OR review)',
    category: "deals",
    tags: ["buy-signal", "signal-type:agency_change"],
  },
  {
    key: "agency-review-account-move",
    signalType: "agency_change",
    q: '("media agency review" OR "creative agency review" OR "advertising account moves") brand',
    category: "deals",
    tags: ["buy-signal", "signal-type:agency_change"],
  },
  {
    key: "brand-product-launch",
    signalType: "product_launch",
    q: 'brand ("launches new product" OR "unveils new product" OR "introduces new product")',
    category: "news",
    tags: ["buy-signal", "signal-type:product_launch"],
  },
  {
    key: "brand-service-launch",
    signalType: "product_launch",
    q: 'brand ("launches new service" OR "unveils new service" OR "introduces new service")',
    category: "news",
    tags: ["buy-signal", "signal-type:product_launch"],
  },
  {
    key: "market-expansion",
    signalType: "expansion",
    q: 'company ("market expansion" OR "enters new market" OR "expands into" OR "new territory")',
    category: "news",
    tags: ["buy-signal", "signal-type:expansion"],
  },
  {
    key: "facility-office-expansion",
    signalType: "expansion",
    q: 'company ("opens new facility" OR "opens new office" OR "major facility opening")',
    category: "news",
    tags: ["buy-signal", "signal-type:expansion"],
  },
] as const;

export const FILING_MENTION_QUERY =
  '(sponsorship OR advertising OR marketing) in the same passage as (spend OR spending OR budget OR expense OR investment OR increase)';

export const BUY_SIGNALS_PER_QUERY_LIMIT = 2;
export const BUY_SIGNALS_PER_TYPE_CAP = 6;
export const BUY_SIGNALS_MAX_PER_RUN = BUY_SIGNAL_TYPES.length * BUY_SIGNALS_PER_TYPE_CAP;
export const BUY_SIGNALS_LOOKBACK_DAYS = 30;
const MAX_FILINGS_PER_COMPANY = 3;
const MAX_PASSAGES_PER_FILING = 2;
const SEC_TIMEOUT_MS = 12_000;
const DEDUP_BATCH = 20;

function dedupeBuySignals(signals: readonly BuySignal[]): BuySignal[] {
  const seen = new Set<string>();
  return signals.filter((signal) => {
    if (seen.has(signal.external_id)) return false;
    seen.add(signal.external_id);
    return true;
  });
}

export interface BuySignal {
  external_id: string;
  signal_type: BuySignalType;
  organization: string | null;
  organization_alias: string | null;
  what_happened: string;
  source_name: string;
  source_url: string;
  published_at: string;
  relevant_passage: string | null;
  query_key: string;
  query_text: string;
}

export interface BuySignalRunResult {
  signals: BuySignal[];
  query_yields: Record<string, { fetched: number; qualifying: number }>;
  fetched: number;
  detected: number;
  selected: number;
  inserted: number;
  skipped_existing: number;
  errors: number;
  duration_ms: number;
  organization_resolution: OrganizationResolutionMetrics;
  sample_error?: string;
}

const QUALIFIERS: Record<Exclude<BuySignalType, "filing_mention">, RegExp[]> = {
  executive_move: [
    /\b(appoint(?:s|ed)?|nam(?:e|es|ed)|hir(?:e|es|ed)|joins?|promot(?:e|es|ed))\b/i,
    /\b(chief marketing officer|cmo|chief commercial officer|head of partnerships|svp(?: of)? marketing|vp(?: of)? marketing|marketing executive)\b/i,
  ],
  venue_project: [
    /\b(stadium|arena|venue)\b/i,
    /\b(renovat(?:e|es|ed|ion)|expand(?:s|ed|ing)?|expansion|construct(?:s|ed|ion)|groundbreaking|breaks ground|approved|opens?)\b/i,
  ],
  budget_increase: [
    /\b(marketing budget|advertising spend|ad spend|marketing spend)\b/i,
    /\b(increas(?:e|es|ed|ing)|rais(?:e|es|ed|ing)|boost(?:s|ed|ing)|grow(?:s|ing)|higher)\b/i,
  ],
  agency_change: [
    /\b(agency of record|\baor\b|media agency|creative agency|advertising account)\b/i,
    /\b(appoint(?:s|ed)?|nam(?:e|es|ed)|select(?:s|ed)?|review|moves?|wins?|taps?|pick(?:s|ed)?)\b/i,
  ],
  product_launch: [
    /\b(launch(?:es|ed)?|unveil(?:s|ed)?|introduc(?:e|es|ed))\b/i,
    /\b(new product|new service|product line|service offering)\b/i,
  ],
  expansion: [
    /\b(expand(?:s|ed|ing)?|expansion|enters?|opens?|launches?)\b/i,
    /\b(new market|new territory|new facility|new office|facility opening|office opening|market entry)\b/i,
  ],
};

const COMPETITOR_TERMS = [
  "genius sports",
  "relo metrics",
  "sponsorcx",
  "trajektory",
  "kore software",
  "kore planning",
  "blinkfire analytics",
  "twelvelabs",
  "kantar sport",
  "hookit",
  "gumgum",
] as const;

function compact(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function articleHeadline(item: RawItem): string {
  const suffix = ` - ${item.source_name}`;
  return item.headline.endsWith(suffix)
    ? item.headline.slice(0, -suffix.length).trim()
    : item.headline.trim();
}

function cleanOrganization(value: string): string | null {
  const cleaned = compact(value)
    .replace(/^(breaking|exclusive|report):\s*/i, "")
    .replace(/[,:;\-\s]+$/g, "")
    .trim();
  if (cleaned.length < 2 || cleaned.length > 100) return null;
  if (/^(company|brand|stadium|arena|agency|executive|marketing)$/i.test(cleaned)) return null;
  if (/^(new report|report|study|survey|analysis)\b/i.test(cleaned)) return null;
  return cleaned;
}

export function resolveOrganization(headline: string): string | null {
  const text = compact(headline).replace(/\s+-\s+[^-]{2,60}$/i, "");
  const leading = text.match(
    /^(.{2,100}?)\s+(?:appoints?|names?|hires?|promotes?|launches?|unveils?|introduces?|opens?|enters?|expands?|announces?|increases?|boosts?|selects?|taps?|picks?|plans?|eyes?|reaps?|reports?)\b/i,
  );
  if (leading) return cleanOrganization(leading[1]);
  const joinsOrganization = text.match(/\bjoins?\s+(.{2,80}?)\s+as\s+(?:new\s+)?(?:chief|cmo|cco|head|svp|vp)\b/i);
  if (joinsOrganization) return cleanOrganization(joinsOrganization[1]);
  const atOrganization = text.match(/\b(?:at|for)\s+([A-Z][\w&.' -]{1,80})(?:\s+as\b|$)/);
  return atOrganization ? cleanOrganization(atOrganization[1]) : null;
}

export function detectNewsBuySignal(item: RawItem, query: BuySignalQuery): BuySignal | null {
  const headline = articleHeadline(item);
  const content = compact(`${headline}. ${item.raw_summary || ""}`);
  if (!QUALIFIERS[query.signalType].every((pattern) => pattern.test(content))) return null;
  if (
    query.signalType === "executive_move"
    && /\b(named one of|award(?:ed|s)?|recogniz(?:e|es|ed)|top women|top executives|power list)\b/i.test(content)
  ) return null;
  if (
    query.signalType === "product_launch"
    && COMPETITOR_TERMS.some((term) => content.toLowerCase().includes(term))
  ) return null;

  return {
    external_id: `${query.signalType}:${item.external_id}`,
    signal_type: query.signalType,
    organization: null,
    organization_alias: resolveOrganization(headline),
    what_happened: headline,
    source_name: item.source_name || item.source,
    source_url: item.url,
    published_at: item.published_at,
    relevant_passage: null,
    query_key: query.key,
    query_text: query.q,
  };
}

export function detectDirectBuySignals(items: readonly RawItem[]): BuySignal[] {
  return dedupeBuySignals(BUY_SIGNAL_QUERIES.flatMap((query) =>
    items
      .map((item) => detectNewsBuySignal(item, query))
      .filter((signal): signal is BuySignal => signal !== null),
  ));
}

function decodeHtml(value: string): string {
  const named: Record<string, string> = {
    amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  };
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const hex = entity[1]?.toLowerCase() === "x";
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return named[entity.toLowerCase()] ?? match;
  });
}

export function filingTextFromHtml(html: string): string {
  return compact(decodeHtml(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " "));
}

export function extractFilingPassages(text: string): string[] {
  const normalized = compact(text);
  if (!normalized) return [];
  const primary = /\b(sponsorship|sponsorships|advertising|marketing)\b/gi;
  const spending = /\b(spend|spending|spent|budget|budgets|expense|expenses|investment|invested|increase|increased)\b/i;
  const passages: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = primary.exec(normalized)) !== null) {
    const start = Math.max(0, normalized.lastIndexOf(".", Math.max(0, match.index - 300)) + 1);
    const nextPeriod = normalized.indexOf(".", Math.min(normalized.length, match.index + 300));
    const end = nextPeriod === -1 ? Math.min(normalized.length, match.index + 350) : nextPeriod + 1;
    const passage = compact(normalized.slice(start, end));
    if (!spending.test(passage) || passage.length < 25) continue;
    if (!passages.includes(passage)) passages.push(passage.slice(0, 700));
    if (passages.length >= MAX_PASSAGES_PER_FILING) break;
  }
  return passages;
}

export function filingPassageToSignal(input: {
  company: string;
  form: string;
  accession: string;
  passage: string;
  passageIndex: number;
  sourceUrl: string;
  publishedAt: string;
}): BuySignal {
  const passageHash = createHash("sha256").update(input.passage).digest("hex").slice(0, 16);
  return {
    external_id: `filing_mention:${input.accession}:${input.passageIndex}:${passageHash}`,
    signal_type: "filing_mention",
    organization: null,
    organization_alias: input.company,
    what_happened: `${input.company} ${input.form} discusses sponsorship, advertising, or marketing spend`,
    source_name: "SEC EDGAR",
    source_url: input.sourceUrl,
    published_at: input.publishedAt,
    relevant_passage: input.passage,
    query_key: "sec-filing-spend-passage",
    query_text: FILING_MENTION_QUERY,
  };
}

async function fetchFilingSignals(now: Date): Promise<BuySignal[]> {
  const cutoff = now.getTime() - BUY_SIGNALS_LOOKBACK_DAYS * 86_400_000;
  const signals: BuySignal[] = [];
  for (const company of SEC_EDGAR_COMPANIES) {
    try {
      const recent = await fetchSecSubmissions(company.cik);
      if (!recent) continue;
      let documentsRead = 0;
      for (let index = 0; index < recent.form.length; index += 1) {
        if (documentsRead >= MAX_FILINGS_PER_COMPANY) break;
        const form = recent.form[index];
        if (!["8-K", "10-Q", "10-K"].includes(form)) continue;
        const filedAt = new Date(recent.filingDate[index]).getTime();
        if (!Number.isFinite(filedAt) || filedAt < cutoff) continue;
        const accession = recent.accessionNumber[index];
        const url = `https://www.sec.gov/Archives/edgar/data/${Number.parseInt(company.cik, 10)}/${accession.replace(/-/g, "")}/${recent.primaryDocument[index]}`;
        documentsRead += 1;
        const response = await fetch(url, {
          headers: { "User-Agent": SEC_EDGAR_USER_AGENT },
          signal: AbortSignal.timeout(SEC_TIMEOUT_MS),
        });
        if (!response.ok) continue;
        const passages = extractFilingPassages(filingTextFromHtml(await response.text()));
        passages.forEach((passage, passageIndex) => {
          signals.push(filingPassageToSignal({
            company: company.name,
            form,
            accession,
            passage,
            passageIndex,
            sourceUrl: url,
            publishedAt: new Date(recent.filingDate[index]).toISOString(),
          }));
        });
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[buy-signals] filing fetch failed for ${company.name}: ${message}`);
    }
  }
  return signals;
}

async function canonicalizeSignal(
  signal: BuySignal,
  context: OrganizationResolutionContext,
  registry: readonly OrganizationCandidate[],
  metrics: OrganizationResolutionMetrics,
): Promise<BuySignal> {
  const resolution = await resolveCanonicalOrganization(
    signal.organization_alias,
    context,
    registry,
  );
  addResolutionMetric(metrics, resolution);
  return {
    ...signal,
    organization: resolution.organization,
    organization_alias: resolution.organizationAlias,
  };
}

async function fetchNewsSignals(
  now: Date,
  registry: readonly OrganizationCandidate[],
  metrics: OrganizationResolutionMetrics,
): Promise<{
  signals: BuySignal[];
  yields: Record<string, { fetched: number; qualifying: number }>;
  fetched: number;
}> {
  const signals: BuySignal[] = [];
  const yields: Record<string, { fetched: number; qualifying: number }> = {};
  let fetched = 0;
  const cutoff = now.getTime() - BUY_SIGNALS_LOOKBACK_DAYS * 86_400_000;
  for (const query of BUY_SIGNAL_QUERIES) {
    const items = await fetchGoogleNewsQueries([query], {
      perQueryLimit: BUY_SIGNALS_PER_QUERY_LIMIT,
      source: "buy_signals_news",
      logPrefix: `buy-signals:${query.key}`,
    });
    const qualifying: BuySignal[] = [];
    for (const item of items) {
      const publishedAt = new Date(item.published_at).getTime();
      if (!Number.isFinite(publishedAt) || publishedAt < cutoff) continue;
      const detected = detectNewsBuySignal(item, query);
      if (!detected) continue;
      qualifying.push(await canonicalizeSignal(detected, {
        headline: articleHeadline(item),
        rawSummary: item.raw_summary || "",
        sourceName: item.source_name || item.source,
        queryKey: query.key,
        queryText: query.q,
      }, registry, metrics));
    }
    fetched += items.length;
    signals.push(...qualifying);
    yields[query.key] = { fetched: items.length, qualifying: qualifying.length };
  }

  const directFeeds = await fetchBuySignalDirectFeeds();
  for (const feed of directFeeds) {
    const recentItems = feed.items.filter((item) => {
      const publishedAt = new Date(item.published_at).getTime();
      return Number.isFinite(publishedAt) && publishedAt >= cutoff;
    });
    const uniqueQualifying = detectDirectBuySignals(recentItems);
    const canonicalQualifying: BuySignal[] = [];
    for (const signal of uniqueQualifying) {
      canonicalQualifying.push(await canonicalizeSignal(signal, {
        headline: signal.what_happened,
        rawSummary: signal.relevant_passage || "",
        sourceName: signal.source_name,
        queryKey: signal.query_key,
        queryText: signal.query_text,
      }, registry, metrics));
    }
    fetched += feed.items.length;
    signals.push(...canonicalQualifying);
    yields[`direct:${feed.key}`] = {
      fetched: feed.items.length,
      qualifying: canonicalQualifying.length,
    };
  }
  return { signals, yields, fetched };
}

export function selectBuySignals(signals: readonly BuySignal[]): BuySignal[] {
  const selected: BuySignal[] = [];
  const seen = new Set<string>();
  for (const type of BUY_SIGNAL_TYPES) {
    const candidates = signals.filter((signal) => signal.signal_type === type);
    for (const signal of candidates) {
      if (seen.has(signal.external_id)) continue;
      seen.add(signal.external_id);
      selected.push(signal);
      if (selected.filter((entry) => entry.signal_type === type).length >= BUY_SIGNALS_PER_TYPE_CAP) break;
    }
  }
  return selected.slice(0, BUY_SIGNALS_MAX_PER_RUN);
}

export function renderBuySignals(signals: readonly BuySignal[]): string {
  if (!signals.length) return "No new buy signals in this window.";
  return signals.map((signal) => {
    const passage = signal.relevant_passage ? ` | Passage: ${signal.relevant_passage}` : "";
    return `- [${signal.signal_type}] ${renderBuySignalOrganization(signal)} | ${signal.what_happened}${passage} - Source: ${signal.source_name}; Date: ${signal.published_at.slice(0, 10)}`;
  }).join("\n");
}

export function renderBuySignalOrganization(signal: {
  organization?: string | null;
  organization_alias?: string | null;
}): string {
  const organization = signal.organization?.trim() || null;
  const alias = signal.organization_alias?.trim() || null;
  if (!organization && alias) {
    return `Organization: Unresolved | Extracted surface form (not canonical): ${alias}`;
  }
  if (!organization) return "Organization: ";
  if (alias && normalizeOrganizationName(alias) !== normalizeOrganizationName(organization)) {
    return `Organization: ${organization} | Extracted surface form: ${alias}`;
  }
  return `Organization: ${organization}`;
}

export async function runBuySignals(options: { persist: boolean; now?: Date } = { persist: true }): Promise<BuySignalRunResult> {
  const startedAt = Date.now();
  const now = options.now ?? new Date();
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const resolutionMetrics = emptyOrganizationResolutionMetrics();
  const registry = await loadOrganizationRegistry(supa);
  resolutionMetrics.registry_errors = registry.errors;
  const news = await fetchNewsSignals(now, registry.candidates, resolutionMetrics);
  const filingDrafts = await fetchFilingSignals(now);
  const filings: BuySignal[] = [];
  for (const signal of filingDrafts) {
    filings.push(await canonicalizeSignal(signal, {
      headline: signal.what_happened,
      rawSummary: signal.relevant_passage || "",
      sourceName: signal.source_name,
      queryKey: signal.query_key,
      queryText: signal.query_text,
    }, registry.candidates, resolutionMetrics));
  }
  const queryYields = {
    ...news.yields,
    "sec-filing-spend-passage": { fetched: filings.length, qualifying: filings.length },
  };
  const selected = selectBuySignals([...news.signals, ...filings]);
  let inserted = 0;
  let skippedExisting = 0;
  let errors = 0;
  let sampleError: string | undefined;

  if (options.persist && selected.length) {
    const existingIds = new Set<string>();
    for (let offset = 0; offset < selected.length; offset += DEDUP_BATCH) {
      const batch = selected.slice(offset, offset + DEDUP_BATCH).map((signal) => signal.external_id);
      const existing = await supa
        .from("buy_signals")
        .select("external_id")
        .in("external_id", batch);
      if (existing.error) {
        errors += 1;
        sampleError ??= existing.error.message.slice(0, 300);
        continue;
      }
      for (const row of existing.data ?? []) existingIds.add(String(row.external_id));
    }
    if (errors === 0) {
      skippedExisting = existingIds.size;
      const newSignals = selected.filter((signal) => !existingIds.has(signal.external_id));
      if (newSignals.length) {
        const stored = await supa.from("buy_signals").upsert(newSignals, {
          onConflict: "external_id",
          ignoreDuplicates: true,
        });
        if (stored.error) {
          errors = 1;
          sampleError = stored.error.message.slice(0, 300);
        } else {
          inserted = newSignals.length;
        }
      }
    }
  }

  return {
    signals: selected,
    query_yields: queryYields,
    fetched: news.fetched + filings.length,
    detected: news.signals.length + filings.length,
    selected: selected.length,
    inserted,
    skipped_existing: skippedExisting,
    errors,
    duration_ms: Date.now() - startedAt,
    organization_resolution: resolutionMetrics,
    ...(sampleError ? { sample_error: sampleError } : {}),
  };
}

export const buySignalsTestHooks = {
  qualifierPatterns: QUALIFIERS,
  competitorTerms: COMPETITOR_TERMS,
};
