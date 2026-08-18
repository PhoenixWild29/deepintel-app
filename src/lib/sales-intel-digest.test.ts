import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { itemFocusAreas, renderSalesIntelDigest, type DigestSections } from "@/lib/sales-intel-digest";
import {
  internalOrSeededProvenance,
  publicPublishedProvenance,
  unknownProvenance,
} from "@/lib/digest-provenance";

const publicFixture = () => publicPublishedProvenance("https://example.com/story", "Fixture Publisher");
const internalFixture = () => internalOrSeededProvenance();

function sections(overrides: Partial<DigestSections> = {}): DigestSections {
  return {
    briefingNarrative: "What matters today: act on the partner signal and monitor the renewal.",
    briefingNarrativeProvenance: internalFixture(),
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
