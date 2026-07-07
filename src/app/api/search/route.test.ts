import { describe, expect, it } from "vitest";
import type { Item } from "@/types";
import { buildKeywordPattern, mergeKeywordItems } from "./keyword";

describe("search keyword fallback helpers", () => {
  it("escapes Postgres LIKE metacharacters without altering punctuation", async () => {
    expect(buildKeywordPattern("comma, parens() percent% underscore_ quote'")).toBe(
      "%comma, parens() percent\\% underscore\\_ quote'%"
    );
  });

  it("dedupes separately queried keyword results by item id", async () => {
    const base = {
      headline: "h",
      ai_summary: "s",
      severity: "medium",
      source_category: "news",
      published_at: "2026-01-01T00:00:00Z",
    } as Item;

    const merged = mergeKeywordItems([
      [{ ...base, id: "a" }, { ...base, id: "b" }],
      [{ ...base, id: "a" }, { ...base, id: "c" }],
    ]);

    expect(merged.map((item) => item.id)).toEqual(["a", "b", "c"]);
  });
});
