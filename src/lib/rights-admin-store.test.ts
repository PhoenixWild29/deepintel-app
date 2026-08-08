import { describe, expect, it, vi } from "vitest";
import { gradeRightsConflict, type RightsSponsorship } from "./ambush-rights-classifier";
import { setAmbushSignalMarket } from "./rights-admin-store";

const ID = "11111111-1111-4111-8111-111111111111";
const sponsorship: RightsSponsorship = {
  id: "deal-beer", brand_id: "ab-inbev", property_id: "world-cup",
  status: "active", is_category_exclusive: true, exclusive_category: "beer",
  territory: "north_america", is_deleted: false,
};

describe("rights admin market curation", () => {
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
