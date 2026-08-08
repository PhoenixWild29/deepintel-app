import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/0047_rights_admin_curation.sql"), "utf8");

describe("0047 rights admin curation migration", () => {
  it("seeds only the approved cited World Cup rights records idempotently", () => {
    expect(sql).toContain("where not exists");
    expect(sql).toContain("Anheuser-Busch InBev");
    expect(sql).toContain("'Visa', true, 'financial_services'");
    expect(sql).toContain("'adidas', false, 'apparel'");
    expect(sql).toContain("inside.fifa.com/tournament-organisation/partners/adidas");
    expect(sql).toContain("www.visa.com.sg/about-visa/newsroom/media-kits/fifa.html");
    expect(sql).toContain("rights_admin_curation_0047");
  });

  it("does not rewrite the inconsistent Ambush Radar category property values", () => {
    expect(sql).not.toMatch(/update\s+ambush_categories/i);
    expect(sql).not.toMatch(/delete\s+from\s+ambush_categories/i);
    expect(sql).not.toMatch(/insert\s+into\s+ambush_categories/i);
  });

  it("limits existing sponsorship writes to additive exclusivity columns without erasing facts", () => {
    const update = sql.slice(sql.indexOf("update sponsorships sponsorship"), sql.indexOf("-- One idempotent"));
    expect(update).toContain("is_category_exclusive =");
    expect(update).toContain("exclusive_category =");
    expect(update).toContain("exclusivity_source_url =");
    expect(update).toContain("coalesce(sponsorship.exclusive_category");
    expect(update).not.toMatch(/territory\s*=/);
    expect(update).not.toMatch(/\b(status|designation|source_item_ids|annual_value)\s*=/);
  });
});
