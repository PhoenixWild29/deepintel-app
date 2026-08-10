import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(process.cwd(), "supabase/migrations/0049_ambush_case_study_brands.sql"),
  "utf8",
);

describe("0049 Ambush Radar case-study Brand migration", () => {
  it("adds Bavaria with the Brand-level beverages vertical and an official citation", () => {
    expect(sql).toContain("'Bavaria',");
    expect(sql).toContain("'beverages',");
    expect(sql).toContain(
      "https://royalswinkels.com/en/portfolio/beers-and-drinks/bavaria",
    );
    expect(sql).not.toMatch(/'Bavaria',[\s\S]*?'beer'/);
  });

  it("adds Puma with the Brand-level apparel vertical and an official citation", () => {
    expect(sql).toContain("'Puma',");
    expect(sql).toContain("'apparel',");
    expect(sql).toContain("https://about.puma.com/en");
  });

  it("guards both Brand inserts case-insensitively without overwriting live rows", () => {
    expect(sql).toContain(
      "lower(existing.canonical_name) = lower(seed.canonical_name)",
    );
    expect(sql).toContain("existing.is_deleted = false");
    expect(sql).toMatch(/insert\s+into\s+brands/i);
    expect(sql).not.toMatch(/update\s+brands/i);
    expect(sql).not.toMatch(/delete\s+from\s+brands/i);
  });

  it("writes one idempotent audit marker and makes no other domain write", () => {
    expect(sql.match(/insert\s+into\s+audit_log/gi)).toHaveLength(1);
    expect(sql).toContain("ambush_case_study_brands_0049");
    expect(sql).toContain(
      "where result_hash = 'ambush_case_study_brands_0049'",
    );
    expect(sql).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+ambush_signals/i);
    expect(sql).not.toMatch(
      /(?:insert\s+into|update|delete\s+from)\s+ambush_rights_assessments/i,
    );
    expect(sql).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+sponsorships/i);
    expect(sql).not.toMatch(/(?:insert\s+into|update|delete\s+from)\s+ambush_categories/i);
  });
});
