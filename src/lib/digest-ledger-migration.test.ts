import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("sales intelligence digest appearance ledger migration", () => {
  const sql = readFileSync(
    join(process.cwd(), "supabase", "migrations", "0060_sales_intel_digest_items.sql"),
    "utf8",
  );

  it("keeps item identity unique while making repeated ledger writes conflict tolerant", () => {
    expect(sql).toMatch(/unique\s*\(item_id\)/i);
    expect(sql).toMatch(/on conflict\s*\(item_id\)\s*do nothing/i);
  });

  it("allows a digest insert to succeed when one included item is already in the ledger", () => {
    const triggerBody = sql.match(
      /create or replace function record_sales_intel_digest_items\(\)[\s\S]*?\$\$;/i,
    )?.[0];

    expect(triggerBody).toBeDefined();
    expect(triggerBody).toMatch(/insert into sales_intel_digest_items/i);
    expect(triggerBody).toMatch(/on conflict\s*\(item_id\)\s*do nothing/i);
    expect(triggerBody).toMatch(/return new;/i);
    expect(triggerBody).not.toMatch(/raise\s+/i);
  });

  it("backfills only deterministic headline or canonical URL matches", () => {
    expect(sql).toContain("position(i.headline in d.markdown) > 0");
    expect(sql).toContain("position(to_jsonb(i.url)::text in d.item_provenance::text) > 0");
  });
});
