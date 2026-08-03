import { describe, expect, it } from "vitest";
import { isSportsBusinessRelevant } from "./relevance-filter";

function item(headline: string, raw_summary = ""): { headline: string; raw_summary: string } {
  return { headline, raw_summary };
}

describe("sports-business relevance filter", () => {
  it.each([
    "Bank renews title sponsorship of PGA TOUR event",
    "Club launches jersey patch partnership with Acme",
    "Formula 1 awards new global media rights deal",
    "NBA names Acme official partner in multi-year deal",
    "NBA appoints new chief marketing officer",
  ])("admits a commercial sports signal: %s", (headline) => {
    expect(isSportsBusinessRelevant(item(headline))).toBe(true);
  });

  it("matches relevant language in the summary", () => {
    expect(isSportsBusinessRelevant(item(
      "Regional bank announces agreement",
      "The company becomes presenting sponsor of the NCAA championship.",
    ))).toBe(true);
  });

  it.each([
    "Metallium Reports Substantial Progress",
    "Embecta Stock Drop Class Action",
    "Detection Tools Market worth $8.85 billion",
    "BayCare Breast Surgery",
    "Broncos' Garett Bolles Named to NFL Top 100",
  ])("rejects non-commercial noise: %s", (headline) => {
    expect(isSportsBusinessRelevant(item(headline))).toBe(false);
  });

  it("does not match sponsorship text inside another word", () => {
    expect(isSportsBusinessRelevant(item("Researchers study cosponsorshipbias in surveys"))).toBe(false);
  });
});
