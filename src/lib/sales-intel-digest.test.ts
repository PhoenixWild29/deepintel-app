import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { itemFocusAreas, renderSalesIntelDigest, type DigestSections } from "@/lib/sales-intel-digest";

function sections(overrides: Partial<DigestSections> = {}): DigestSections {
  return {
    briefingNarrative: "What matters today: act on the partner signal and monitor the renewal.",
    topItems: [{ text: "[HIGH] Fixture: WNBA partner activation expands", sourceName: "NBA PR", date: "2026-07-11" }],
    sponsorships: [{ text: "Fixture Brand x Fixture Arena | Review: pending", sourceName: "GlobeNewswire Sports", date: "2026-07-10" }],
    buySignals: [],
    hotLeads: [],
    recommendedActions: [{ text: "[HIGH] Fixture signal | FOR: DAVE - Review the rights package.", sourceName: "NBA PR", date: "2026-07-11" }],
    ambushRadar: [{ text: "[SEEDED DEMO DATA] Fixture ambush | Confidence: 91% | Review: confirmed", sourceName: "DeepIntel Ambush Radar demo seed", date: "2026-07-11" }],
    focusAreas: {
      "charlotte-market": [],
      "college-athletics": [{ text: "[MEDIUM] College rights move", sourceName: "ACC News", date: "2026-07-11" }],
      "golf-premium": [],
    },
    renewals: [{ text: "Fixture renewal target 2026-08-01", sourceName: "DeepIntel Deal Ops (DEMO-SEEDED: public knowledge, manual entry)", date: "2026-08-01" }],
    venueOpportunities: [{ text: "Fixture Brand at Fixture Arena", sourceName: "DeepIntel entity graph fixture", date: "2026-07-11" }],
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
});
