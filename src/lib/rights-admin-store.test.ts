import { describe, expect, it, vi } from "vitest";
import { gradeRightsConflict, type RightsSponsorship } from "./ambush-rights-classifier";
import { currentPendingRightsAssessments, RIGHTS_TERRITORIES,
  reviewAmbushRightsAssessment, setAmbushSignalMarket } from "./rights-admin-store";

const ID = "11111111-1111-4111-8111-111111111111";
const sponsorship: RightsSponsorship = {
  id: "deal-beer", brand_id: "ab-inbev", property_id: "world-cup",
  status: "active", is_category_exclusive: true, exclusive_category: "beer",
  territory: "north_america", is_deleted: false,
};

describe("rights admin market curation", () => {
  it("exposes the complete 13-value controlled territory vocabulary", () => {
    expect(RIGHTS_TERRITORIES).toEqual([
      "global", "worldwide", "us", "ca", "mx", "uk", "eu", "emea",
      "apac", "latam", "mena", "north_america", "other",
    ]);
  });

  it("moves a pending proposal from strong to strongest and back when an admin sets then clears market", async () => {
    let market: "us" | null = null;
    const updates: Array<{ market: "us" | null }> = [];
    const audits: Record<string, unknown>[] = [];
    const db = { from: vi.fn((table: string) => {
      if (table === "audit_log") return { insert: async (row: Record<string, unknown>) => {
        audits.push(row); return { error: null };
      } };
      if (table === "ambush_signals") return { update: (row: { market: "us" | null }) => ({
        eq: () => ({ select: () => ({ maybeSingle: async () => {
          updates.push(row); market = row.market; return { data: { id: ID, market }, error: null };
        } }) }),
      }) };
      throw new Error(`unexpected table ${table}`);
    }) };
    const reassess = vi.fn(async () => {
      const graded = gradeRightsConflict({ brandId: "bavaria", brandVertical: "beverages",
        propertyId: "world-cup", market, sponsorships: [sponsorship] });
      return { strong: graded.strength === "strong" ? 1 : 0,
        strongest: graded.strength === "strongest" ? 1 : 0 };
    });

    const inside = await setAmbushSignalMarket(ID, "us", "steve", db as never, reassess as never);
    const cleared = await setAmbushSignalMarket(ID, null, "steve", db as never, reassess as never);

    expect(inside?.reassessment).toMatchObject({ strong: 0, strongest: 1 });
    expect(cleared?.reassessment).toMatchObject({ strong: 1, strongest: 0 });
    expect(updates).toEqual([{ market: "us" }, { market: null }]);
    expect(audits).toHaveLength(2);
    expect(audits[0]).toMatchObject({ agent_id: "rights_admin", tool: "set_ambush_signal_market",
      args: { reviewer_persona_id: "steve", signal_id: ID, market: "us" } });
  });
});

describe("rights assessment review", () => {
  it("counts only current unsuperseded pending assessments", () => {
    expect(currentPendingRightsAssessments([
      { id: "old", review_status: "review_pending", supersedes_assessment_id: null },
      { id: "latest", review_status: "review_pending", supersedes_assessment_id: "old" },
      { id: "confirmed", review_status: "confirmed", supersedes_assessment_id: null },
    ])).toEqual([
      { id: "latest", review_status: "review_pending", supersedes_assessment_id: "old" },
    ]);
  });

  it.each([
    ["confirm", "confirmed"],
    ["reject", "rejected"],
  ] as const)("maps %s to the atomic review RPC", async (decision, reviewStatus) => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    await expect(reviewAmbushRightsAssessment(
      ID, decision, "steve", { rpc } as never
    )).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledWith("admin_review_ambush_rights_assessment", {
      p_assessment_id: ID,
      p_review_status: reviewStatus,
      p_reviewer_persona_id: "steve",
    });
  });
});
