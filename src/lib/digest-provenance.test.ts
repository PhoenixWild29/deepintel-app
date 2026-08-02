import { describe, expect, it } from "vitest";
import {
  PROVENANCE_ORIGINS,
  buySignalProvenance,
  normalizeCarriedPublicUrl,
  publicPublishedProvenance,
  publisherOrUnknown,
} from "@/lib/digest-provenance";
import { normalizeHotLeadSourceUrl } from "@/lib/hot-leads";

describe("digest provenance normalization", () => {
  it("keeps the three stable factual origin values", () => {
    expect(PROVENANCE_ORIGINS).toEqual(["public_published", "internal_or_seeded", "unknown"]);
  });

  it("uses the exact PR 147 URL normalization function", () => {
    const carried = "https://example.com/story/#section";
    expect(normalizeCarriedPublicUrl(carried)).toBe(normalizeHotLeadSourceUrl(carried));
  });

  it("records explicit unknowns instead of guessing invalid URLs or aggregator publishers", () => {
    expect(publicPublishedProvenance("not a URL", "Google News")).toEqual({
      provenance_origin: "unknown",
      canonical_public_url: "unknown",
      publisher_or_issuing_body: "unknown",
      demo_seeded_not_publicly_attributable: false,
    });
    expect(publisherOrUnknown("DeepIntel resolver")).toBe("unknown");
  });

  it("records a filing's filer as issuing body and its filing URL as the claim URL", () => {
    expect(buySignalProvenance({
      signal_type: "filing_mention",
      organization: "Wells Fargo & Company",
      source_name: "SEC EDGAR",
      source_url: "https://www.sec.gov/Archives/edgar/data/72971/filing.htm",
    })).toMatchObject({
      provenance_origin: "public_published",
      canonical_public_url: "https://www.sec.gov/Archives/edgar/data/72971/filing.htm",
      publisher_or_issuing_body: "Wells Fargo & Company",
    });
  });

  it("records the reporting publication rather than a competitor named in the item", () => {
    const metadata = publicPublishedProvenance(
      "https://www.sportspro.com/news/relo-metrics-launch/",
      "SportsPro",
    );
    expect(metadata.publisher_or_issuing_body).toBe("SportsPro");
    expect(metadata.publisher_or_issuing_body).not.toBe("Relo Metrics");
  });
});
