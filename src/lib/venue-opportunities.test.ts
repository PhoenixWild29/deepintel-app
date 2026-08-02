import { describe, expect, it } from "vitest";
import { rankVenueOpportunities, venueOpportunitiesToDigestLines } from "@/lib/venue-opportunities";

describe("venue opportunity query", () => {
  it("excludes current clients and ranks non-client brands by universe tier", () => {
    const rows = [
      {
        id: "s-current", property_id: "wfc", designation: "title_sponsor",
        source_item_ids: ["item-current"], updated_at: "2026-07-10T12:00:00Z",
        brand: { id: "wells", canonical_name: "Wells Fargo", account_id: "acct-current" },
      },
      {
        id: "s-tier3", property_id: "wfc", designation: "official_partner",
        source_item_ids: ["item-3"], updated_at: "2026-07-09T12:00:00Z",
        brand: { id: "brand-3", canonical_name: "Zulu Brand", account_id: "acct-3" },
      },
      {
        id: "s-tier1", property_id: "wfc", designation: "official_supplier",
        source_item_ids: ["item-1"], updated_at: "2026-07-11T12:00:00Z",
        brand: { id: "brand-1", canonical_name: "Alpha Brand", account_id: "acct-1" },
      },
    ];
    const result = rankVenueOpportunities(
      rows,
      new Map([["wfc", "Wells Fargo Championship"]]),
      new Map([["acct-1", 1 as const], ["acct-3", 3 as const]]),
      new Set(["acct-current"]),
    );

    expect(result.map((row) => row.brand_name)).toEqual(["Alpha Brand", "Zulu Brand"]);
    expect(result.every((row) => row.property_name === "Wells Fargo Championship")).toBe(true);
    expect(result[0]).toMatchObject({ universe_tier: 1, source_item_id: "item-1" });
  });

  it("produces digest lines with source and date", () => {
    const lines = venueOpportunitiesToDigestLines([{
      sponsorship_id: "s1", property_id: "p1", property_name: "Wells Fargo Championship",
      brand_id: "b1", brand_name: "Acme", account_id: "a1", universe_tier: 2,
      designation: "official partner", source_item_id: "i1", source_name: "NBA PR",
      source_url: "https://example.com/venue", source_date: "2026-07-11",
    }]);
    expect(lines[0]).toEqual({
      text: "Acme (Tier 2) is official partner at Wells Fargo Championship",
      sourceName: "NBA PR",
      date: "2026-07-11",
      provenance: {
        provenance_origin: "internal_or_seeded",
        canonical_public_url: "https://example.com/venue",
        publisher_or_issuing_body: "NBA PR",
        demo_seeded_not_publicly_attributable: false,
      },
    });
  });
});
