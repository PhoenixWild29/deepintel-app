import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(process.cwd(), "supabase/migrations/0048_payments_rights_resolution.sql"),
  "utf8",
);

describe("0048 payments rights resolution migration", () => {
  it("appends the approved Property alias idempotently without rewriting category seeds", () => {
    expect(sql).toContain("array['FIFA World Cup 2026']::text[]");
    expect(sql).toContain("coalesce(aliases, '{}'::text[])");
    expect(sql).toContain("from unnest(coalesce(aliases, '{}'::text[]))");
    expect(sql).not.toMatch(/update\s+ambush_categories/i);
    expect(sql).not.toMatch(/insert\s+into\s+ambush_categories/i);
  });

  it("adds the cited PayPal financial-services Brand only when absent", () => {
    expect(sql).toContain("'PayPal', '{}'::text[], 'financial_services'");
    expect(sql).toContain("https://about.pypl.com/about-us/default.aspx");
    expect(sql).toMatch(/insert\s+into\s+brands/i);
    expect(sql).toMatch(/where\s+not\s+exists/i);
  });

  it("records the edition-model caveat and one idempotent audit marker", () => {
    expect(sql).toContain("properties.parent_property_id");
    expect(sql).toContain("edition-specific Property children");
    expect(sql).toContain("payments_rights_resolution_0048");
    expect(sql).toContain("where result_hash = 'payments_rights_resolution_0048'");
  });

  it("leaves signal resolution and append-only reassessment to the existing classifier", () => {
    expect(sql).not.toMatch(/update\s+ambush_signals/i);
    expect(sql).not.toMatch(/insert\s+into\s+ambush_rights_assessments/i);
  });
});
