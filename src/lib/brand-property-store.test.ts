import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => {
    throw new Error("test does not read from Supabase");
  }),
}));

import { brandPropertyStoreTestHooks } from "@/lib/brand-property-store";

describe("brand/property people section guards", () => {
  it("renders only canonical non-deleted people", () => {
    expect(
      brandPropertyStoreTestHooks.isRenderablePerson({
        profile_status: "canonical",
        is_deleted: false,
      })
    ).toBe(true);
    expect(
      brandPropertyStoreTestHooks.isRenderablePerson({
        profile_status: "review_pending",
        is_deleted: false,
      })
    ).toBe(false);
    expect(
      brandPropertyStoreTestHooks.isRenderablePerson({
        profile_status: "canonical",
        is_deleted: true,
      })
    ).toBe(false);
  });
});
