import { describe, expect, it } from "vitest";
import { selectUniverseProspects } from "@/lib/prospect-lanes";

describe("selectUniverseProspects", () => {
  it("uses the latest real linked signal and preserves universe tier", () => {
    const result = selectUniverseProspects(
      [{ account_id: "a1", universe_tier: 1, accounts: { canonical_name: "Acme" } }],
      [{ account_id: "a1", item_id: "old" }, { account_id: "a1", item_id: "new" }],
      [
        { id: "old", headline: "Old", ai_summary: null, published_at: "2026-07-01T00:00:00Z", source_name: "Old News" },
        { id: "new", headline: "New", ai_summary: "Summary", published_at: "2026-07-11T00:00:00Z", source_name: "NBA PR" },
      ],
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      item_id: "new",
      account_name: "Acme",
      lane: "universe",
      universe_tier: 1,
    });
  });

  it("does not fabricate a prospect when an account lacks a linked source item", () => {
    const result = selectUniverseProspects(
      [{ account_id: "a1", universe_tier: 2, accounts: { canonical_name: "Acme" } }],
      [],
      [],
    );
    expect(result).toEqual([]);
  });
});
