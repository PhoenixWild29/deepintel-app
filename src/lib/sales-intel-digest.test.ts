import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  collectDigestDisabledSources,
  collectDigestProvenanceSummary,
  itemFocusAreas,
  renderDigestProvenanceBlock,
  renderSalesIntelDigest,
  type DigestSections,
} from "@/lib/sales-intel-digest";
import { buildHotLeadGroups } from "@/lib/hot-leads";
import {
  internalOrSeededProvenance,
  publicPublishedProvenance,
  unknownProvenance,
} from "@/lib/digest-provenance";

const { getServiceClientMock, queryCalls } = vi.hoisted(() => ({
  getServiceClientMock: vi.fn(),
  queryCalls: [] as Array<{
    table: string;
    calls: Array<[string, ...unknown[]]>;
  }>,
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: getServiceClientMock,
}));

const publicFixture = () => publicPublishedProvenance("https://example.com/story", "Fixture Publisher");
const internalFixture = () => internalOrSeededProvenance();

function queryBuilder(table: string) {
  const calls: Array<[string, ...unknown[]]> = [];
  queryCalls.push({ table, calls });
  const result = table === "items"
    ? { data: [{ source: "front_office_sports" }, { source: "front_office_sports" }], error: null }
    : { data: [{ summary: { selected: 13, inserted: 1 } }], error: null };

  const builder = {
    select: (...args: unknown[]) => {
      calls.push(["select", ...args]);
      return builder;
    },
    not: (...args: unknown[]) => {
      calls.push(["not", ...args]);
      return builder;
    },
    eq: (...args: unknown[]) => {
      calls.push(["eq", ...args]);
      return builder;
    },
    gte: (...args: unknown[]) => {
      calls.push(["gte", ...args]);
      return builder;
    },
    lte: (...args: unknown[]) => {
      calls.push(["lte", ...args]);
      return builder;
    },
    then: (resolve: (value: typeof result) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };

  return builder;
}

function sections(overrides: Partial<DigestSections> = {}): DigestSections {
  return {
    briefingNarrative: "What matters today: act on the partner signal and monitor the renewal.",
    briefingNarrativeProvenance: internalFixture(),
    provenanceSummary: {
      itemsScored: 3,
      buySignalsQualified: 1,
      buySignalsNew: 1,
      sourceCounts: [
        { source: "acc_news", count: 1 },
        { source: "nba_pr", count: 2 },
      ],
      disabledSources: [
        { source: "google news rss", reason: "robots.txt disallows /rss/search" },
      ],
    },
    topItems: [{ text: "[HIGH] Fixture: WNBA partner activation expands", sourceName: "NBA PR", date: "2026-07-11", provenance: publicFixture() }],
    sponsorships: [{ text: "Fixture Brand x Fixture Arena | Review: pending", sourceName: "GlobeNewswire Sports", date: "2026-07-10", provenance: internalFixture() }],
    buySignals: [],
    hotLeads: [],
    recommendedActions: [{ text: "[HIGH] Fixture signal | FOR: DAVE - Review the rights package.", sourceName: "NBA PR", date: "2026-07-11", provenance: internalFixture() }],
    ambushRadar: [{ text: "[SEEDED DEMO DATA] Fixture ambush | Confidence: 91% | Review: confirmed", sourceName: "DeepIntel Ambush Radar demo seed", date: "2026-07-11", provenance: internalFixture() }],
    focusAreas: {
      "charlotte-market": [],
      "college-athletics": [{ text: "[MEDIUM] College rights move", sourceName: "ACC News", date: "2026-07-11", provenance: publicFixture() }],
      "golf-premium": [],
    },
    renewals: [{ text: "Fixture renewal target 2026-08-01", sourceName: "DeepIntel Deal Ops (DEMO-SEEDED: public knowledge, manual entry)", date: "2026-08-01", provenance: internalOrSeededProvenance({ demoSeededDealOps: true }) }],
    venueOpportunities: [{ text: "Fixture Brand at Fixture Arena", sourceName: "DeepIntel entity graph fixture", date: "2026-07-11", provenance: internalFixture() }],
    ...overrides,
  };
}

describe("renderSalesIntelDigest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queryCalls.length = 0;
  });

  afterEach(() => vi.unstubAllEnvs());

  it("maps sales personas and source tags into the three focus areas", () => {
    expect(itemFocusAreas({ persona_relevance: ["ryan"] })).toEqual(["charlotte-market"]);
    expect(itemFocusAreas({ persona_relevance: ["dave"] })).toEqual(["college-athletics"]);
    expect(itemFocusAreas({ persona_relevance: ["michael"] })).toEqual(["golf-premium"]);
    expect(itemFocusAreas({ tags: ["focus-area:golf-premium"] })).toEqual(["golf-premium"]);
  });

  it("keeps the committed sample generated from the renderer contract", () => {
    const rendered = renderSalesIntelDigest("2026-07-11", sections());
    const sample = readFileSync(join(process.cwd(), "docs", "samples", "sales-intel-digest-2026-07-11.md"), "utf8")
      .replace(/^<!--.*?-->\r?\n\r?\n/s, "")
      .replace(/\r\n/g, "\n");
    expect(sample).toBe(rendered.markdown);
  });

  it("renders the digest provenance block after the generated date and before the narrative", () => {
    const result = renderSalesIntelDigest("2026-07-11", sections());
    const expected = [
      "Generated for 2026-07-11. Internal delivery is controlled by the digest email gate.",
      "",
      "digest_provenance:",
      "items_scored: 3",
      "buy_signals_qualified: 1",
      "buy_signals_new: 1",
      "source_count: acc_news, 1",
      "source_count: nba_pr, 2",
      "disabled_source: google news rss, disabled, robots.txt disallows /rss/search",
      "",
      "## Briefing narrative",
    ].join("\n");

    expect(result.markdown).toContain(expected);
  });

  it("keeps existing digest rendering below the provenance block byte-identical", () => {
    const before = renderSalesIntelDigest("2026-07-11", sections()).markdown;
    const after = renderSalesIntelDigest("2026-07-11", sections({
      provenanceSummary: {
        itemsScored: 99,
        buySignalsQualified: 42,
        buySignalsNew: 2,
        sourceCounts: [{ source: "different_source", count: 99 }],
        disabledSources: [],
      },
    })).markdown;
    const fromNarrative = (markdown: string) => markdown.slice(markdown.indexOf("## Briefing narrative"));

    expect(fromNarrative(after)).toBe(fromNarrative(before));
  });

  it("uses stable fallback lines when no provenance facts are present", () => {
    expect(renderDigestProvenanceBlock(undefined)).toEqual([
      "digest_provenance:",
      "items_scored: 0",
      "buy_signals_qualified: 0",
      "buy_signals_new: 0",
      "source_count: none, 0",
      "disabled_source: none",
      "",
    ]);
  });

  it("derives disabled source lines from the same health data exposed by /api/health", () => {
    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "0");

    expect(collectDigestDisabledSources()).toContainEqual({
      source: "google news rss",
      reason: "robots.txt disallows /rss/search",
    });
  });

  it("counts provenance health using operational timestamps", async () => {
    getServiceClientMock.mockReturnValue({ from: queryBuilder });

    const summary = await collectDigestProvenanceSummary("2026-08-23T20:00:00.000Z", "2026-08-23T20:05:00.000Z");
    const itemCalls = queryCalls.find((entry) => entry.table === "items")?.calls ?? [];
    const buySignalCalls = queryCalls.find((entry) => entry.table === "cron_runs")?.calls ?? [];

    expect(summary.itemsScored).toBe(2);
    expect(summary.buySignalsQualified).toBe(13);
    expect(summary.buySignalsNew).toBe(1);
    expect(summary.sourceCounts).toEqual([{ source: "front_office_sports", count: 2 }]);
    expect(itemCalls).toContainEqual(["gte", "reasoned_at", "2026-08-23T20:00:00.000Z"]);
    expect(itemCalls).toContainEqual(["lte", "reasoned_at", "2026-08-23T20:05:00.000Z"]);
    expect(buySignalCalls).toContainEqual(["eq", "job", "refresh-buy-signals"]);
    expect(buySignalCalls).toContainEqual(["eq", "ok", true]);
    expect(buySignalCalls).toContainEqual(["gte", "finished_at", "2026-08-23T20:00:00.000Z"]);
    expect(buySignalCalls).toContainEqual(["lte", "finished_at", "2026-08-23T20:05:00.000Z"]);
  });

  it("renders enrichment sections, FOR routing, review state, and demo caveats", () => {
    const result = renderSalesIntelDigest("2026-07-11", sections());

    expect(result.markdown).toContain("## Briefing narrative");
    expect(result.markdown).toContain("## Top to Act On");
    expect(result.markdown).toContain("## Buy signals");
    expect(result.markdown).toContain("No new buy signals in this window.");
    expect(result.markdown).toContain("FOR: DAVE - Review the rights package");
    expect(result.markdown).toContain("## Ambush radar");
    expect(result.markdown).toContain("Confidence: 91% | Review: confirmed");
    expect(result.markdown).toContain("[SEEDED DEMO DATA]");
    expect(result.markdown).toContain("DEMO-SEEDED: public knowledge, manual entry");
    expect(result.markdown).toContain("### charlotte-market");
    expect(result.markdown).toContain("### college-athletics");
    expect(result.markdown).toContain("### golf-premium");
    expect(result.sectionCounts).toMatchObject({
      briefing_narrative: 1,
      recommended_actions: 1,
      ambush_radar: 1,
      focus_area_college_athletics: 1,
    });
  });

  it("renders an existing stored public URL after the established publisher and date", () => {
    const result = renderSalesIntelDigest("2026-07-11", sections());

    expect(result.markdown).toContain(
      "- [HIGH] Fixture: WNBA partner activation expands - Source: NBA PR; Date: 2026-07-11; URL: https://example.com/story",
    );
  });

  it("leaves a URL-less or malformed item exactly as it rendered before", () => {
    const malformedProvenance = {
      ...unknownProvenance(),
      canonical_public_url: "not a public URL",
    };
    const result = renderSalesIntelDigest("2026-07-11", sections({
      topItems: [{
        text: "[HIGH] Stored URL unavailable",
        sourceName: "Fixture Publisher",
        date: "2026-07-11",
        provenance: malformedProvenance,
      }],
    }));
    const expected = "- [HIGH] Stored URL unavailable - Source: Fixture Publisher; Date: 2026-07-11";
    const renderedLine = result.markdown.split("\n").find((entry) => entry.includes("Stored URL unavailable"));

    expect(renderedLine).toBe(expected);
    expect(renderedLine).not.toMatch(/URL:|null|none|not a public URL/i);
  });

  it("keeps every digest section present and in its established order", () => {
    const headings = renderSalesIntelDigest("2026-07-11", sections()).markdown
      .split("\n")
      .filter((line) => line.startsWith("## "));

    expect(headings).toEqual([
      "## Briefing narrative",
      "## Top items by severity for sales personas",
      "## New sponsorship detections",
      "## Buy signals",
      "## Hot leads",
      "## Top to Act On",
      "## Ambush radar",
      "## Focus areas",
      "## Renewals due and overdue",
      "## Venue opportunities",
    ]);
  });

  it("changes only Buy signals and Hot leads when organization metadata changes", () => {
    const before = renderSalesIntelDigest("2026-08-03", sections()).markdown;
    const after = renderSalesIntelDigest("2026-08-03", sections({
      buySignals: [{
        text: "[venue_project] Organization: Unresolved | Extracted surface form (not canonical): Broncos | Broncos eye 2027 for new stadium groundbreaking",
        sourceName: "Yahoo Sports",
        date: "2026-08-02",
        provenance: publicFixture(),
      }],
      hotLeads: buildHotLeadGroups([{
        signal_type: "venue_project",
        organization: null,
        organization_alias: "Broncos",
        what_happened: "Broncos eye 2027 for new stadium groundbreaking",
        source_name: "Yahoo Sports",
        source_url: "https://example.com/broncos",
        published_at: "2026-08-02T10:00:00.000Z",
      }]),
    })).markdown;
    const withoutOrganizationSections = (markdown: string) => markdown.replace(
      /## Buy signals[\s\S]*?(?=## Top to Act On)/,
      "",
    );

    expect(withoutOrganizationSections(after)).toBe(withoutOrganizationSections(before));
  });

  it("keeps all non-URL markdown, counts, item sets, and item order invariant across provenance values", () => {
    const before = sections();
    const after = sections({
      topItems: before.topItems.map((entry) => ({ ...entry, provenance: unknownProvenance() })),
      sponsorships: before.sponsorships.map((entry) => ({ ...entry, provenance: publicFixture() })),
      renewals: before.renewals.map((entry) => ({ ...entry, provenance: unknownProvenance() })),
    });

    const renderedBefore = renderSalesIntelDigest("2026-07-11", before);
    const renderedAfter = renderSalesIntelDigest("2026-07-11", after);
    const withoutUrlSuffixes = (markdown: string) => markdown.replace(/; URL: https?:\/\/\S+$/gm, "");
    expect(withoutUrlSuffixes(renderedAfter.markdown)).toBe(withoutUrlSuffixes(renderedBefore.markdown));
    expect(renderedAfter.sectionCounts).toEqual(renderedBefore.sectionCounts);
    expect(Object.fromEntries(Object.entries(renderedAfter.itemProvenance).map(([key, rows]) => [
      key,
      rows.map((row) => row.rendered_item),
    ]))).toEqual(Object.fromEntries(Object.entries(renderedBefore.itemProvenance).map(([key, rows]) => [
      key,
      rows.map((row) => row.rendered_item),
    ])));
  });

  it("attaches an allowed origin to every real digest item and flags demo deal ops", () => {
    const metadata = renderSalesIntelDigest("2026-07-11", sections()).itemProvenance;
    const rows = Object.values(metadata).flat();
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(["public_published", "internal_or_seeded", "unknown"]).toContain(row.provenance_origin);
    }
    expect(metadata.renewals[0]).toMatchObject({
      provenance_origin: "internal_or_seeded",
      canonical_public_url: "unknown",
      publisher_or_issuing_body: "unknown",
      demo_seeded_not_publicly_attributable: true,
    });
  });

  it("keeps every rendered item cited", () => {
    const result = renderSalesIntelDigest("2026-07-11", sections());
    for (const bullet of result.markdown.split("\n").filter((entry) => entry.startsWith("- "))) {
      expect(bullet).toMatch(/Source: .+; Date: \d{4}-\d{2}-\d{2}/);
    }
  });

  it("does not count a failure fallback as a generated briefing narrative", () => {
    const result = renderSalesIntelDigest("2026-07-11", sections({
      briefingNarrative: "Brief unavailable: see items below.",
      briefingNarrativeIsFallback: true,
    }));

    expect(result.sectionCounts.briefing_narrative).toBe(0);
  });

  it("renders exact focus empty states and no filler", () => {
    const result = renderSalesIntelDigest("2026-07-11", sections({
      briefingNarrative: "",
      topItems: [],
      sponsorships: [],
      buySignals: [],
      recommendedActions: [],
      ambushRadar: [],
      focusAreas: {
        "charlotte-market": [],
        "college-athletics": [],
        "golf-premium": [],
      },
      renewals: [],
      venueOpportunities: [],
    }));

    expect(result.markdown.match(/No new items in this window/g)).toHaveLength(4);
    expect(result.markdown).toContain("No resolved-organization buy signals in this window.");
    expect(result.markdown).not.toContain("pending Workstream");
  });
  it("qualifies the unchanged narrative when recovered items are rendered", () => {
    const narrative = "Slow morning for your desk — both items are golf-premium signals.";
    const withoutRecovery = renderSalesIntelDigest("2026-08-03", sections({
      briefingNarrative: narrative,
    })).markdown;
    const withRecovery = renderSalesIntelDigest("2026-08-03", sections({
      briefingNarrative: narrative,
      recoveredItemCount: 2,
    })).markdown;
    const scopeLine = "Narrative scope: the narrative above covers current-window items only and does not account for the 2 recovered item(s) shown in the sections below.";

    expect(withoutRecovery).not.toContain("Narrative scope:");
    expect(withRecovery).toContain([
      narrative,
      "",
      scopeLine,
      "",
      "Source: DeepIntel morning brief generator; Date: 2026-08-03",
    ].join("\n"));
    expect(withRecovery).toContain(narrative);
  });

  it("keeps the recovery-volume log structured and observable", () => {
    const source = readFileSync(
      join(process.cwd(), "src", "lib", "sales-intel-digest.ts"),
      "utf8",
    );

    expect(source).toContain('event: "sales_intel_digest_recovery"');
    expect(source).toContain("admitted_count: recoveryItems.length");
  });

});
