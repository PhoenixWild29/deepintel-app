import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||= "test-anon-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test-service-role-key";
});
import type { RawItem } from "@/types";
import {
  BUY_SIGNAL_QUERIES,
  BUY_SIGNAL_TYPES,
  BUY_SIGNALS_MAX_PER_RUN,
  BUY_SIGNALS_PER_QUERY_LIMIT,
  BUY_SIGNALS_PER_TYPE_CAP,
  detectNewsBuySignal,
  extractFilingPassages,
  filingPassageToSignal,
  renderBuySignals,
  renderBuySignalOrganization,
  selectBuySignals,
  type BuySignal,
  type BuySignalQuery,
} from "@/lib/buy-signals";
import { MAX_PER_RUN, SCORING_TIER_RESERVATIONS } from "@/lib/reasoner";
import { SOURCE_AGENTS } from "@/lib/sources";

function raw(headline: string, summary = ""): RawItem {
  return {
    external_id: `fixture:${headline}`,
    source: "buy_signals_news",
    source_category: "news",
    source_name: "Fixture News",
    url: "https://example.com/signal",
    headline,
    raw_summary: summary,
    published_at: "2026-08-02T12:00:00.000Z",
  };
}

function query(type: BuySignalQuery["signalType"]): BuySignalQuery {
  const found = BUY_SIGNAL_QUERIES.find((entry) => entry.signalType === type);
  if (!found) throw new Error(`Missing query for ${type}`);
  return found;
}

function signal(type: BuySignal["signal_type"], index: number): BuySignal {
  return {
    external_id: `${type}:${index}`,
    signal_type: type,
    organization: index % 2 ? null : `Organization ${index}`,
    organization_alias: index % 2 ? null : `Organization ${index}`,
    what_happened: `Event ${index}`,
    source_name: "Fixture News",
    source_url: `https://example.com/${type}/${index}`,
    published_at: "2026-08-02T12:00:00.000Z",
    relevant_passage: null,
    query_key: `fixture-${type}`,
    query_text: `fixture ${type}`,
  };
}

describe("buy-signals detection", () => {
  it("covers all seven stable signal types with fixture-backed queries", () => {
    const detected = [
      detectNewsBuySignal(
        raw("Acme appoints a new chief marketing officer"),
        query("executive_move"),
      ),
      detectNewsBuySignal(
        raw("Metro Arena announces renovation and expansion"),
        query("venue_project"),
      ),
      detectNewsBuySignal(
        raw("Acme increases advertising spend and marketing budget"),
        query("budget_increase"),
      ),
      detectNewsBuySignal(
        raw("Acme names Bright Co its agency of record"),
        query("agency_change"),
      ),
      detectNewsBuySignal(
        raw("Acme launches new product line"),
        query("product_launch"),
      ),
      detectNewsBuySignal(
        raw("Acme expands into new market"),
        query("expansion"),
      ),
      filingPassageToSignal({
        company: "Acme Corp",
        form: "10-K",
        accession: "000000-26-000001",
        passage: "We increased advertising and marketing spend by $4 million.",
        passageIndex: 0,
        sourceUrl: "https://sec.example/filing",
        publishedAt: "2026-08-02T00:00:00.000Z",
      }),
    ].filter((entry): entry is BuySignal => entry !== null);

    expect(new Set(detected.map((entry) => entry.signal_type))).toEqual(new Set(BUY_SIGNAL_TYPES));
    expect(BUY_SIGNAL_QUERIES.map((entry) => entry.signalType)).not.toContain("filing_mention");
  });

  it("requires qualifying content instead of emitting an empty-shell signal", () => {
    expect(detectNewsBuySignal(
      raw("Weekly marketing and advertising roundup"),
      query("budget_increase"),
    )).toBeNull();
    expect(extractFilingPassages("This filing contains ordinary governance information.")).toEqual([]);
    expect(detectNewsBuySignal(
      raw("Acme CMO named one of the top women in marketing"),
      query("executive_move"),
    )).toBeNull();
  });

  it("extracts and carries the relevant filing passage, not only the title", () => {
    const passages = extractFilingPassages(
      "Revenue increased. We increased our advertising and marketing spend by $4 million to support growth. Other matters followed.",
    );
    expect(passages).toHaveLength(1);
    const result = filingPassageToSignal({
      company: "Acme Corp",
      form: "10-K",
      accession: "000000-26-000002",
      passage: passages[0],
      passageIndex: 0,
      sourceUrl: "https://sec.example/filing",
      publishedAt: "2026-08-02T00:00:00.000Z",
    });
    expect(result.signal_type).toBe("filing_mention");
    expect(result.relevant_passage).toContain("advertising and marketing spend");
  });

  it("always carries signal_type and permits an unresolved organization", () => {
    const unresolved = detectNewsBuySignal(
      raw("New arena construction approved"),
      query("venue_project"),
    );
    expect(unresolved).toMatchObject({
      signal_type: "venue_project",
      organization: null,
      organization_alias: null,
    });
    expect(renderBuySignals([unresolved!])).toContain("Organization:  | New arena construction approved");
  });

  it("renders canonical names and unresolved aliases without hiding either signal", () => {
    expect(renderBuySignalOrganization({
      organization: "Wells Fargo",
      organization_alias: "Wells Fargo & Company",
    })).toBe("Organization: Wells Fargo | Extracted surface form: Wells Fargo & Company");
    expect(renderBuySignalOrganization({
      organization: null,
      organization_alias: "Broncos",
    })).toBe("Organization: Unresolved | Extracted surface form (not canonical): Broncos");
  });

  it("does not duplicate competitor product launches in the brand product lane", () => {
    expect(detectNewsBuySignal(
      raw("GumGum launches new product line"),
      query("product_launch"),
    )).toBeNull();
  });

  it("preserves per-type representation within the independent cap", () => {
    const crowded = BUY_SIGNAL_TYPES.flatMap((type) =>
      Array.from({ length: BUY_SIGNALS_PER_TYPE_CAP + 3 }, (_, index) => signal(type, index)),
    );
    const selected = selectBuySignals(crowded);
    expect(selected).toHaveLength(BUY_SIGNALS_MAX_PER_RUN);
    for (const type of BUY_SIGNAL_TYPES) {
      expect(selected.filter((entry) => entry.signal_type === type)).toHaveLength(BUY_SIGNALS_PER_TYPE_CAP);
    }
  });

  it("keeps the news scoring budget, reservations, and every source cap unchanged", () => {
    expect(MAX_PER_RUN).toBe(55);
    expect(SCORING_TIER_RESERVATIONS).toEqual({ 1: 39, 2: 12, 3: 4 });
    expect(BUY_SIGNALS_PER_QUERY_LIMIT).toBe(2);
    expect(BUY_SIGNALS_MAX_PER_RUN).toBe(42);
    expect(Object.fromEntries(SOURCE_AGENTS.map((agent) => [agent.name, agent.cap]))).toEqual({
      focus_area_news: 9,
      anchor_sponsor_news: 8,
      competitor_intel_news: 22,
      sports_business_journal: 3,
      sports_business_ventures: 2,
      business_wire_sports: 5,
      sec_edgar: 5,
      pga_tour_news: 5,
      sportspro: 5,
      sports_travel: 5,
      front_office_sports: 5,
      sportico: 5,
      bloomberg_sports: 5,
      sportstechx: 5,
      sportcal: 3,
      usopc: 3,
      sports_tech_investments: 3,
      federal_register: 3,
      nfl_news: 3,
      mls_news: 4,
      nascar_news: 3,
      google_news: 5,
      ncaa_news: 2,
      globe_newswire: 2,
      pr_newswire: 2,
      nba_pr: 2,
      mlb_news: 1,
      formula_one: 1,
      reddit: 3,
      hackernews: 1,
      bleacher_report: 1,
      espn: 1,
    });
  });
});
