import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  assessAmbushRightsForItems,
  gradeRightsConflict,
  territoryContains,
  type RightsSponsorship,
} from "@/lib/ambush-rights-classifier";
import { matchCanonicalEntity } from "@/lib/activation-classifier";

const base: RightsSponsorship = {
  id: "deal-beer", brand_id: "ab-inbev", property_id: "world-cup",
  status: "active", is_category_exclusive: true, exclusive_category: "beer",
  territory: null, is_deleted: false,
};
const grade = (overrides: Partial<Parameters<typeof gradeRightsConflict>[0]> = {}) =>
  gradeRightsConflict({ brandId: "bavaria", brandVertical: "beverages",
    propertyId: "world-cup", market: null, sponsorships: [base], ...overrides });

describe("rights ladder", () => {
  it("caps a category conflict at strong when market is unknown and raises it when contained", () => {
    expect(grade()).toMatchObject({ strength: "strong", sponsorshipId: "deal-beer", conflictCategory: "beer" });
    expect(grade({ market: "us" }).strength).toBe("strongest");
    expect(territoryContains("north_america", "ca")).toBe(true);
    expect(territoryContains("emea", "mena")).toBe(true);
  });

  it.each([
    ["different property", { sponsorships: [{ ...base, property_id: "other-property" }] }],
    ["unknown vertical", { brandVertical: null }],
    ["rumored deal", { sponsorships: [{ ...base, status: "rumored" }] }],
    ["announced deal", { sponsorships: [{ ...base, status: "announced_not_started" }] }],
  ] as const)("keeps %s weak", (_label, overrides) => {
    expect(grade(overrides as never)).toMatchObject({ strength: "weak", sponsorshipId: null });
  });

  it("fails soft to weak and generated copy makes no legal conclusion", () => {
    const outcomes = [grade(), grade({ market: "us" }), grade({ failSoft: true })];
    expect(outcomes[2].strength).toBe("weak");
    expect(outcomes.map((row) => row.reasoning).join(" "))
      .not.toMatch(/\b(illegal|infringement|violation|unlawful)\b/i);
  });

  it("refuses ambiguous canonical entity matches instead of guessing", () => {
    expect(matchCanonicalEntity("Shared", [
      { id: "one", canonical_name: "Shared", aliases: [] },
      { id: "two", canonical_name: "Shared", aliases: [] },
    ])).toBeNull();
  });

  it("keeps an apparel activation weak on rights while its confusion grade stays strongest", () => {
    const confusionGrade = "strongest";
    const rights = grade({ brandVertical: "apparel", sponsorships: [{ ...base,
      id: "deal-adidas", brand_id: "adidas", exclusive_category: "apparel",
      is_category_exclusive: false }] });
    expect({ confusionGrade, rightsStrength: rights.strength })
      .toEqual({ confusionGrade: "strongest", rightsStrength: "weak" });
  });
});

function fixture(options: { sponsorshipsThrow?: boolean; market?: "us" | null;
  category?: "beer" | "apparel"; prior?: { id: string; basis_fingerprint: string } | null } = {}) {
  const updates: Record<string, unknown>[] = [];
  const assessments: Record<string, unknown>[] = [];
  const audits: Record<string, unknown>[] = [];
  const signal = { id: "signal-1", category_id: "beer", ambusher: "Bavaria",
    source_item_id: "item-1", resolved_brand_id: null, resolved_property_id: null,
    market: options.market ?? null, grade: "strongest", geography: "United States" };
  const client = { from: vi.fn((table: string) => {
    if (table === "ambush_signals") return {
      select: () => ({ in: async () => ({ data: [signal], error: null }) }),
      update: (value: Record<string, unknown>) => ({ eq: async () => {
        updates.push(value); return { data: null, error: null };
      } }),
    };
    if (table === "ambush_categories") return { select: async () => ({
      data: [{ id: "beer", property: "FIFA World Cup 2026" }], error: null }) };
    if (table === "brands") return { select: () => ({ eq: async () => ({
      data: [{ id: "bavaria", canonical_name: "Bavaria", aliases: [], vertical: "beverages" }], error: null }) }) };
    if (table === "properties") return { select: () => ({ eq: async () => ({
      data: [{ id: "world-cup", canonical_name: "FIFA World Cup 2026", aliases: [] }], error: null }) }) };
    if (table === "sponsorships") return { select: () => ({ eq: () => ({ eq: async () => {
      if (options.sponsorshipsThrow) throw new Error("rights read unavailable");
      return { data: [{ ...base, exclusive_category: options.category ?? "beer" }], error: null };
    } }) }) };
    if (table === "ambush_rights_assessments") return {
      select: () => {
        const chain = { eq: () => chain, order: () => chain, limit: () => chain,
          maybeSingle: async () => ({ data: options.prior ?? null, error: null }) };
        return chain;
      },
      insert: async (value: Record<string, unknown>) => {
        assessments.push(value); return { data: null, error: null };
      },
    };
    if (table === "audit_log") return { insert: async (value: Record<string, unknown>) => {
      audits.push(value); return { data: null, error: null };
    } };
    throw new Error(`unexpected table ${table}`);
  }) };
  return { client, updates, assessments, audits };
}

describe("rights assessment persistence", () => {
  it.each([[null, "strong"], ["us", "strongest"]] as const)(
    "writes %s-market rights as %s and always leaves the proposal pending",
    async (market, expected) => {
      const f = fixture({ market });
      const result = await assessAmbushRightsForItems(["item-1"], f.client as never);
      expect(result[expected]).toBe(1);
      expect(f.assessments[0]).toMatchObject({ proposed_strength: expected,
        review_status: "review_pending", reviewed_by_persona_id: null });
    },
  );

  it("reopens a materially changed confirmed conflict as an append-only pending proposal", async () => {
    const f = fixture({ category: "apparel",
      prior: { id: "prior-confirmed", basis_fingerprint: "old" } });
    const result = await assessAmbushRightsForItems(["item-1"], f.client as never);

    expect(result).toMatchObject({ scanned: 1, resolved: 1, assessed: 1, weak: 1 });
    expect(f.updates).toEqual([{ resolved_brand_id: "bavaria", resolved_property_id: "world-cup" }]);
    expect(f.updates[0]).not.toHaveProperty("grade");
    expect(f.updates[0]).not.toHaveProperty("market");
    expect(f.assessments[0]).toMatchObject({ ambush_signal_id: "signal-1",
      proposed_strength: "weak", review_status: "review_pending",
      supersedes_assessment_id: "prior-confirmed", reviewed_by_persona_id: null });
    expect(f.assessments[0]).not.toHaveProperty("confirmed");
    expect(f.audits).toHaveLength(1);
  });

  it("appends an A to B to A return without creating churn on an immediate rerun", async () => {
    const initial = fixture();
    await assessAmbushRightsForItems(["item-1"], initial.client as never);
    const initialBasis = String(initial.assessments[0].basis_fingerprint);

    const returned = fixture({ prior: {
      id: "prior-strongest",
      basis_fingerprint: "different-market-state",
    } });
    const returnedResult = await assessAmbushRightsForItems(["item-1"], returned.client as never);
    const returnedBasis = String(returned.assessments[0].basis_fingerprint);

    expect(returnedResult).toMatchObject({ assessed: 1, strong: 1, unchanged: 0 });
    expect(returned.assessments[0]).toMatchObject({
      supersedes_assessment_id: "prior-strongest",
      review_status: "review_pending",
    });
    expect(returnedBasis).not.toBe(initialBasis);
    expect(returnedBasis).toContain(":prior-strongest");

    const immediateRerun = fixture({ prior: {
      id: "returned-strong",
      basis_fingerprint: returnedBasis,
    } });
    const rerunResult = await assessAmbushRightsForItems(["item-1"], immediateRerun.client as never);
    expect(rerunResult).toMatchObject({ assessed: 0, unchanged: 1 });
    expect(immediateRerun.assessments).toHaveLength(0);
  });

  it("persists a weak pending proposal when the rights lookup throws", async () => {
    const f = fixture({ sponsorshipsThrow: true });
    const result = await assessAmbushRightsForItems(["item-1"], f.client as never);
    expect(result).toMatchObject({ assessed: 1, weak: 1, errors: 1 });
    expect(f.assessments[0]).toMatchObject({ proposed_strength: "weak",
      review_status: "review_pending", conflicting_sponsorship_id: null });
    expect(String(f.assessments[0].reasoning)).toContain("unavailable");
  });
});

describe("0046 migration invariants", () => {
  const sql = readFileSync(join(process.cwd(), "supabase", "migrations",
    "0046_ambush_rights_assessments.sql"), "utf8").toLowerCase();
  const source = readFileSync(join(process.cwd(), "src", "lib",
    "ambush-rights-classifier.ts"), "utf8").toLowerCase();

  it("is idempotent, append-only, service-role-only, and database-enforces the ladder", () => {
    expect(sql).toContain("create table if not exists ambush_rights_assessments");
    expect(sql).toContain("ambush_rights_candidate_strength_check");
    expect(sql).toContain("ambush_rights_strong_conflict_check");
    expect(sql).toContain("ambush_rights_conflict_category_check");
    expect(sql).toContain("supersedes_assessment_id");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("revoke all on table ambush_rights_assessments from public, anon, authenticated");
    expect(sql).toContain("grant select, insert on table ambush_rights_assessments to service_role");
    expect(sql).not.toContain("grant all on table ambush_rights_assessments");
    expect(sql).not.toMatch(/^\s*(?:update|delete\s+from|insert\s+into)\b/m);
  });

  it("never derives market from geography or writes a confirmed assessment", () => {
    expect(source).not.toContain("geography");
    expect(source).not.toContain('review_status: "confirmed"');
    expect(source).toContain('review_status: "review_pending"');
  });
});
