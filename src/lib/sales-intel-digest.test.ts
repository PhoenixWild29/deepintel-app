import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderSalesIntelDigest } from "@/lib/sales-intel-digest";

describe("renderSalesIntelDigest", () => {
  it("keeps the committed sample generated from the renderer contract", () => {
    const rendered = renderSalesIntelDigest("2026-07-11", {
      topItems: [{ text: "[HIGH] Fixture: WNBA partner activation expands", sourceName: "NBA PR", date: "2026-07-11" }],
      sponsorships: [{ text: "Fixture Brand x Fixture Arena", sourceName: "GlobeNewswire Sports", date: "2026-07-10" }],
      renewals: [{ text: "DEMO-SEEDED Fixture renewal target 2026-08-01", sourceName: "DeepIntel Deal Ops fixture", date: "2026-08-01" }],
      venueOpportunities: [{ text: "Fixture Brand (Tier 1) is official partner at Fixture Arena", sourceName: "DeepIntel entity graph fixture", date: "2026-07-11" }],
    });
    const sample = readFileSync(join(process.cwd(), "docs", "samples", "sales-intel-digest-2026-07-11.md"), "utf8")
      .replace(/^<!--.*?-->\r?\n\r?\n/s, "")
      .replace(/\r\n/g, "\n");
    expect(sample).toBe(rendered.markdown);
  });

  it("renders all five required sections with cited lines", () => {
    const result = renderSalesIntelDigest("2026-07-11", {
      topItems: [{ text: "[HIGH] Brand expands league deal", sourceName: "NBA PR", date: "2026-07-11" }],
      sponsorships: [{ text: "Acme × Example Arena", sourceName: "Sportico", date: "2026-07-10" }],
      renewals: [{ text: "Acme renewal target 2026-08-01", sourceName: "DeepIntel Deal Ops", date: "2026-08-01" }],
      venueOpportunities: [{ text: "Acme at Example Arena", sourceName: "DeepIntel entity graph", date: "2026-07-11" }],
    });

    expect(result.markdown).toContain("## Top items by severity for sales personas");
    expect(result.markdown).toContain("## New sponsorship detections");
    expect(result.markdown).toContain("## Hot leads");
    expect(result.markdown).toContain("pending buy-signals document");
    expect(result.markdown).toContain("## Renewals due and overdue");
    expect(result.markdown).toContain("## Venue opportunities");
    for (const bullet of result.markdown.split("\n").filter((entry) => entry.startsWith("- "))) {
      expect(bullet).toMatch(/Source: .+; (Date|Review date): \d{4}-\d{2}-\d{2}/);
    }
    expect(result.sectionCounts).toEqual({
      top_items: 1,
      sponsorship_detections: 1,
      hot_leads: 0,
      renewals: 1,
      venue_opportunities: 1,
    });
  });

  it("renders honest empty states and the Workstream F placeholder", () => {
    const result = renderSalesIntelDigest("2026-07-11", {
      topItems: [],
      sponsorships: [],
      renewals: [],
    });

    expect(result.markdown).toContain("No qualifying sales-persona items");
    expect(result.markdown).toContain("No new sponsorship detections");
    expect(result.markdown).toContain("No renewals due or overdue");
    expect(result.markdown).toContain("pending Workstream F venue-opportunity query");
  });

  it("renders an honest empty venue result once Workstream F is wired", () => {
    const result = renderSalesIntelDigest("2026-07-11", {
      topItems: [], sponsorships: [], renewals: [], venueOpportunities: [],
    });
    expect(result.markdown).toContain("No reviewed venue opportunities were found.");
    expect(result.markdown).not.toContain("pending Workstream F venue-opportunity query");
  });
});
