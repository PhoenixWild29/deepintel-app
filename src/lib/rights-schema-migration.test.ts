import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(process.cwd(), "supabase", "migrations", "0045_rights_exclusivity_schema.sql"),
  "utf8",
).toLowerCase();

describe("0045 rights and exclusivity schema", () => {
  it("is additive and idempotent without mutating entity rows", () => {
    expect(sql).toContain("create table if not exists rights_holders");
    expect(sql).toContain("create table if not exists property_rights");
    expect(sql.match(/add column if not exists/g)).toHaveLength(10);
    expect(sql).not.toMatch(/\bdrop\s+(?:table|column|constraint|index)\b/);
    expect(sql).not.toMatch(/^\s*(?:update|delete\s+from|insert\s+into)\b/m);
  });

  it("enforces cited rights, exclusivity, and service-role-only RLS", () => {
    expect(sql).toContain("property_rights_source_url_check");
    expect(sql).toContain("sponsorships_exclusivity_source_url_check");
    expect(sql).toContain("property_rights_one_primary_uidx");
    expect(sql).toContain("property_rights_edge_uidx");
    expect(sql).toContain("alter table rights_holders enable row level security");
    expect(sql).toContain("alter table property_rights enable row level security");
    expect(sql).toContain("revoke all on table rights_holders, property_rights from public, anon, authenticated");
  });

  it("keeps the category and market vocabularies locked", () => {
    for (const value of [
      "financial_services", "payments", "credit_card", "wireless_carrier",
      "beer", "soft_drink", "energy_drink", "qsr",
    ]) expect(sql).toContain(`'${value}'`);
    for (const value of [
      "global", "worldwide", "us", "ca", "mx", "uk", "eu", "emea",
      "apac", "latam", "mena", "north_america", "other",
    ]) expect(sql).toContain(`'${value}'`);
  });
});
