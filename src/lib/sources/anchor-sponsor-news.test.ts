import { describe, expect, it } from "vitest";
import { anchorSponsorNewsTestHooks } from "./anchor-sponsor-news";

describe("dedicated anchor-sponsor Google News lane", () => {
  it("runs all eight core account queries every run with a bounded refill pool", () => {
    expect(anchorSponsorNewsTestHooks.queries).toHaveLength(8);
    expect(anchorSponsorNewsTestHooks.perQueryLimit).toBe(2);
    expect(anchorSponsorNewsTestHooks.fetchResultCap).toBe(16);
    expect(anchorSponsorNewsTestHooks.queries.map((query) => query.q)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Wells Fargo"),
        expect.stringContaining("Prudential"),
        expect.stringContaining("AAA"),
        expect.stringContaining("AWS"),
        expect.stringContaining("HSBC"),
        expect.stringContaining("UnitedHealth"),
      ])
    );
  });
});
