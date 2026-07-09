import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => {
    throw new Error("test does not read from Supabase");
  }),
}));

import {
  brandPropertyStoreTestHooks,
  getActivationBadgesBulk,
} from "@/lib/brand-property-store";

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

describe("activation badge bulk helper", () => {
  it("marks items with pending or confirmed activation signals", async () => {
    const itemIds = ["item-1", "item-2", "item-3"];
    const query: Record<string, unknown> = {};
    query.select = vi.fn(() => query);
    query.in = vi.fn(() => query);
    query.eq = vi.fn(async () => ({
      data: [
        { source_item_id: "item-1" },
        { source_item_id: "item-2" },
        { source_item_id: null },
      ],
      error: null,
    }));
    const supa = {
      from: vi.fn(() => query),
    };

    const result = await getActivationBadgesBulk(itemIds, supa as never);

    expect(supa.from).toHaveBeenCalledWith("activation_signals");
    expect(query.select).toHaveBeenCalledWith("source_item_id");
    expect(query.in).toHaveBeenNthCalledWith(1, "source_item_id", itemIds);
    expect(query.in).toHaveBeenNthCalledWith(2, "status", ["review_pending", "confirmed"]);
    expect(query.eq).toHaveBeenCalledWith("is_deleted", false);
    expect(Array.from(result).sort()).toEqual(["item-1", "item-2"]);
  });
});
