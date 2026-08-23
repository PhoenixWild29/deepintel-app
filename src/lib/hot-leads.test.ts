import { describe, expect, it } from "vitest";
import {
  buildHotLeadGroups,
  hotLeadCount,
  renderHotLeadsBlock,
  type HotLeadInput,
} from "@/lib/hot-leads";

function signal(overrides: Partial<HotLeadInput> = {}): HotLeadInput {
  return {
    signal_type: "product_launch",
    organization: "Acme Sports",
    organization_alias: "Acme Sports",
    what_happened: "launched a new service",
    source_name: "Example News",
    source_url: "https://example.com/acme-launch",
    published_at: "2026-08-01T12:00:00.000Z",
    ...overrides,
  };
}

describe("hot leads", () => {
  it("renders resolved-organization signals with every required field", () => {
    const groups = buildHotLeadGroups([signal()]);
    const rendered = renderHotLeadsBlock("2026-08-02", groups).join("\n");

    expect(rendered).toContain("**Organization: Acme Sports**");
    expect(rendered).toContain("[product_launch] launched a new service");
    expect(rendered).toContain(
      "Source: Example News; Date: 2026-08-01; URL: https://example.com/acme-launch",
    );
    expect(hotLeadCount(groups)).toBe(1);
  });

  it("stores the canonical public URL used by buy-signal digest provenance", () => {
    const groups = buildHotLeadGroups([
      signal({ source_url: "  https://example.com/acme-launch/#fragment  " }),
    ]);
    const rendered = renderHotLeadsBlock("2026-08-02", groups).join("\n");

    expect(groups[0].signals[0].sourceUrl).toBe("https://example.com/acme-launch");
    expect(rendered).toContain(
      "Source: Example News; Date: 2026-08-01; URL: https://example.com/acme-launch",
    );
    expect(rendered).not.toContain("#fragment");
  });

  it.each(["", "not a public URL"])(
    "leaves the prior line unchanged when the stored URL is %j",
    (sourceUrl) => {
      const groups = buildHotLeadGroups([signal({ source_url: sourceUrl })]);
      const rendered = renderHotLeadsBlock("2026-08-02", groups).join("\n");
      const expected = "  - [product_launch] launched a new service - Source: Example News; Date: 2026-08-01";

      expect(rendered.split("\n")).toContain(expected);
      expect(rendered).not.toMatch(/URL:|null|none|not a public URL/i);
    },
  );

  it("renders the honest empty state and excludes unresolved organizations", () => {
    const groups = buildHotLeadGroups([
      signal({ organization: null, organization_alias: null }),
      signal({ organization: "   ", organization_alias: "   ", source_url: "https://example.com/blank" }),
    ]);

    expect(groups).toEqual([]);
    expect(renderHotLeadsBlock("2026-08-02", groups).join("\n")).toContain(
      "No resolved-organization buy signals in this window. - Source: DeepIntel digest window; Date: 2026-08-02",
    );
  });

  it("retains an unresolved extracted alias in a separately labeled group", () => {
    const groups = buildHotLeadGroups([signal({
      organization: null,
      organization_alias: "Broncos",
      signal_type: "venue_project",
      what_happened: "Broncos eye 2027 for new stadium groundbreaking",
    })]);
    const rendered = renderHotLeadsBlock("2026-08-03", groups).join("\n");

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      organization: "Broncos",
      canonicalOrganization: null,
      isCanonical: false,
    });
    expect(rendered).toContain("**Unresolved organization alias (not canonical): Broncos**");
    expect(hotLeadCount(groups)).toBe(1);
  });

  it("merges canonical groups while preserving recency ordering and both distinct URLs", () => {
    const groups = buildHotLeadGroups([
      signal({
        organization: "Denver Broncos",
        organization_alias: "Broncos",
        signal_type: "filing_mention",
        what_happened: "reported stadium planning expense",
        source_url: "https://example.com/broncos-new",
        published_at: "2026-08-03T10:00:00.000Z",
      }),
      signal({
        organization: "Denver Broncos",
        organization_alias: "Denver Broncos",
        signal_type: "venue_project",
        what_happened: "opened a stadium planning process",
        source_url: "https://example.com/broncos-old",
        published_at: "2026-08-02T10:00:00.000Z",
      }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].organization).toBe("Denver Broncos");
    expect(groups[0].signals.map((entry) => entry.whatHappened)).toEqual([
      "reported stadium planning expense",
      "opened a stadium planning process",
    ]);
    expect(groups[0].signals).toHaveLength(2);
    expect(renderHotLeadsBlock("2026-08-03", groups).join("\n")).toContain(
      "Extracted surface form: Broncos",
    );
  });

  it("orders by recency then severity while keeping each organization together", () => {
    const groups = buildHotLeadGroups([
      signal({
        organization: "Acme Sports",
        signal_type: "filing_mention",
        what_happened: "reported marketing spend",
        source_url: "https://example.com/acme-new",
        published_at: "2026-08-02T10:00:00.000Z",
      }),
      signal({
        organization: "Beta Brands",
        signal_type: "agency_change",
        what_happened: "appointed a new agency",
        source_url: "https://example.com/beta",
        published_at: "2026-08-01T10:00:00.000Z",
      }),
      signal({
        organization: "Acme Sports",
        signal_type: "venue_project",
        what_happened: "opened a venue project",
        source_url: "https://example.com/acme-old",
        published_at: "2026-07-31T10:00:00.000Z",
      }),
      signal({
        organization: "Charlie Group",
        signal_type: "filing_mention",
        what_happened: "reported advertising spend",
        source_url: "https://example.com/charlie",
        published_at: "2026-08-01T10:00:00.000Z",
      }),
    ]);

    expect(groups.map((group) => group.organization)).toEqual([
      "Acme Sports",
      "Beta Brands",
      "Charlie Group",
    ]);
    expect(groups[0].signals.map((entry) => entry.whatHappened)).toEqual([
      "reported marketing spend",
      "opened a venue project",
    ]);
    expect(groups[1].signals[0].severity).toBe("high");
    expect(groups[2].signals[0].severity).toBe("low");

    const rendered = renderHotLeadsBlock("2026-08-02", groups).join("\n");
    expect(rendered.match(/Organization: Acme Sports/g)).toHaveLength(1);
  });

  it("deduplicates sponsorship overlap by source URL without title-based cross-organization deduplication", () => {
    const sharedEvent = "announced a major commercial expansion";
    const groups = buildHotLeadGroups(
      [
        signal({ what_happened: "already in sponsorship detections" }),
        signal({ organization: "Beta Brands", what_happened: sharedEvent, source_url: "https://example.com/beta-event" }),
        signal({ organization: "Charlie Group", what_happened: sharedEvent, source_url: "https://example.com/charlie-event" }),
      ],
      new Set(["https://example.com/acme-launch/"]),
    );

    expect(groups.map((group) => group.organization)).toEqual(["Beta Brands", "Charlie Group"]);
    expect(hotLeadCount(groups)).toBe(2);
  });
});
