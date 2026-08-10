import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(process.cwd(), "supabase/migrations/0050_ambush_rights_review.sql"),
  "utf8",
).toLowerCase();

describe("0050 Ambush rights review migration", () => {
  it("revokes Supabase defaults before granting exact service-role privileges", () => {
    expect(sql).toContain(
      "from public, anon, authenticated, service_role",
    );
    expect(sql).toContain(
      "grant select, insert on table ambush_rights_assessments to service_role",
    );
    expect(sql).toContain(
      "grant update (review_status, reviewed_by_persona_id, reviewed_at, is_deleted)",
    );
    expect(sql).not.toContain("grant all on table ambush_rights_assessments");
    expect(sql).not.toMatch(/grant update \([^)]*proposed_strength/);
  });

  it("updates only the three lifecycle fields and gates stale reviews", () => {
    const update = sql.slice(
      sql.indexOf("update ambush_rights_assessments assessment"),
      sql.indexOf("returning ambush_signal_id"),
    );
    expect(update).toContain("review_status = p_review_status");
    expect(update).toContain("reviewed_by_persona_id = p_reviewer_persona_id");
    expect(update).toContain("reviewed_at = now()");
    expect(update).not.toContain("proposed_strength");
    expect(update).not.toContain("reasoning =");
    expect(update).toContain("assessment.review_status = 'review_pending'");
    expect(update).toContain("successor.supersedes_assessment_id = assessment.id");
  });

  it("writes the audit row inside the same function transaction", () => {
    expect(sql).toContain("create or replace function admin_review_ambush_rights_assessment");
    expect(sql).toContain("insert into audit_log");
    expect(sql).toContain("'review_ambush_rights_assessment'");
    expect(sql).toContain("to service_role, postgres");
  });
});
