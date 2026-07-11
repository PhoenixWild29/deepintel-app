import { describe, expect, it } from "vitest";
import {
  DOSSIER_MAX_CHARACTERS,
  renderAccountDossier,
  type DossierAccount,
} from "@/lib/account-dossier-export";

describe("renderAccountDossier", () => {
  it("marks demo values and includes people provenance and review dates", () => {
    const markdown = renderAccountDossier([
      {
        name: "Wells Fargo",
        domain: "wellsfargo.com",
        isAnchor: true,
        deals: [{
          name: "Championship sponsorship",
          status: "active",
          renewalDate: "2026-12-31",
          notes: "demo seed — public knowledge, manual entry",
        }],
        people: [{
          name: "Alex Example",
          title: "CMO",
          sourceLabel: "Company newsroom",
          sourceUrl: "https://example.com/alex",
          reviewDate: "2026-07-10T12:00:00Z",
          profileStatus: "canonical",
        }],
        propertyIntel: [{
          brand: "Wells Fargo",
          property: "PGA TOUR",
          designation: "official partner",
          status: "active",
          sourceBacked: true,
          sourceDate: "2026-07-09T10:00:00Z",
        }],
      },
    ], "2026-07-11");

    expect(markdown).toContain("[demo-seeded]");
    expect(markdown).toContain("Source: Company newsroom (https://example.com/alex); Review date: 2026-07-10");
    expect(markdown).toContain("Review-then-execute");
    expect(markdown).toContain("Wells Fargo is official partner at PGA TOUR");
    expect(markdown).toContain("[source-backed]");
    expect(markdown.length).toBeLessThan(DOSSIER_MAX_CHARACTERS);
  });

  it("truncates only at account boundaries to stay under 10k", () => {
    const accounts: DossierAccount[] = Array.from({ length: 100 }, (_, index) => ({
      name: `Account ${index} ${"x".repeat(120)}`,
      deals: [],
      people: [],
    }));
    const markdown = renderAccountDossier(accounts, "2026-07-11");

    expect(markdown.length).toBeLessThanOrEqual(DOSSIER_MAX_CHARACTERS);
    expect(markdown).toContain("Additional accounts omitted");
  });
});
