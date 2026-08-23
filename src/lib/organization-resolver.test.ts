import { describe, expect, it, vi } from "vitest";
import {
  normalizeOrganizationName,
  resolveCanonicalOrganization,
  type OrganizationCandidate,
  type OrganizationResolutionContext,
} from "@/lib/organization-resolver";

const context = (overrides: Partial<OrganizationResolutionContext> = {}): OrganizationResolutionContext => ({
  headline: "Broncos eye 2027 for new stadium groundbreaking",
  rawSummary: "",
  sourceName: "Yahoo Sports",
  queryKey: "venue-renovation-construction",
  queryText: '(stadium OR arena) (renovation OR expansion OR "new construction" OR groundbreaking)',
  ...overrides,
});

const candidate = (overrides: Partial<OrganizationCandidate> = {}): OrganizationCandidate => ({
  id: "property:denver",
  entityType: "property",
  canonicalName: "Denver Broncos",
  aliases: ["Broncos"],
  evidenceTerms: ["Denver", "NFL"],
  ...overrides,
});

describe("organization resolver", () => {
  it("records an ambiguous surface form as unresolved instead of silently guessing", async () => {
    const model = vi.fn();
    const result = await resolveCanonicalOrganization("Broncos", context(), [], model);

    expect(result).toMatchObject({
      organization: null,
      organizationAlias: "Broncos",
      modelInvoked: false,
    });
    expect(model).not.toHaveBeenCalled();
  });

  it("retains the original alias when an exact registry alias resolves canonically", async () => {
    const result = await resolveCanonicalOrganization(
      "Wells Fargo & Company",
      context({ headline: "Wells Fargo & Company reports advertising expense" }),
      [candidate({
        id: "brand:wells",
        entityType: "brand",
        canonicalName: "Wells Fargo",
        aliases: ["Wells Fargo & Company"],
        evidenceTerms: ["financial services"],
      })],
    );

    expect(result).toMatchObject({
      organization: "Wells Fargo",
      organizationAlias: "Wells Fargo & Company",
    });
  });

  it("accepts model assistance only among candidates at 0.90 with evidence present", async () => {
    const candidates = [
      candidate({ evidenceTerms: [] }),
      candidate({
        id: "property:brisbane",
        canonicalName: "Brisbane Broncos",
        evidenceTerms: [],
      }),
    ];
    const model = vi.fn().mockResolvedValue({
      candidate_id: "property:denver",
      confidence: 0.91,
      evidence_tokens: ["Denver"],
    });
    const result = await resolveCanonicalOrganization(
      "Broncos",
      context({ headline: "Denver stadium plan advances for Broncos" }),
      candidates,
      model,
    );

    expect(result).toMatchObject({
      organization: "Denver Broncos",
      organizationAlias: "Broncos",
      modelInvoked: true,
      modelAccepted: true,
      modelRejected: false,
    });
  });

  it("rejects low-confidence, invented, or unsupported model choices", async () => {
    const candidates = [
      candidate({ evidenceTerms: [] }),
      candidate({ id: "property:brisbane", canonicalName: "Brisbane Broncos", evidenceTerms: [] }),
    ];
    for (const response of [
      { candidate_id: "property:denver", confidence: 0.89, evidence_tokens: ["Broncos"] },
      { candidate_id: "property:invented", confidence: 0.99, evidence_tokens: ["Broncos"] },
      { candidate_id: "property:denver", confidence: 0.99, evidence_tokens: ["Denver"] },
    ]) {
      const result = await resolveCanonicalOrganization(
        "Broncos",
        context(),
        candidates,
        vi.fn().mockResolvedValue(response),
      );
      expect(result).toMatchObject({
        organization: null,
        organizationAlias: "Broncos",
        modelInvoked: true,
        modelAccepted: false,
        modelRejected: true,
      });
    }
  });

  it("distinguishes no extracted organization from an unresolved alias", async () => {
    await expect(resolveCanonicalOrganization(null, context(), [])).resolves.toMatchObject({
      organization: null,
      organizationAlias: null,
    });
  });

  it("normalizes casing, spacing, punctuation, and apostrophe variants for matching", () => {
    expect(normalizeOrganizationName("  WENDY’S, ")).toBe("wendy's");
  });
});
