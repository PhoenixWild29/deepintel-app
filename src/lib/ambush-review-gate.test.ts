import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  join(
    process.cwd(),
    "supabase",
    "migrations",
    "0033_ambush_review_gate.sql"
  ),
  "utf8"
).replace(/\r\n/g, "\n");

function functionBody(name: string): string {
  const start = migration.indexOf(`create or replace function ${name}(`);
  const end = migration.indexOf(`revoke all on function ${name}`, start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return migration.slice(start, end);
}

describe("Ambush Radar review-gate migration", () => {
  it.each([
    ["ambush_confirm_signal", "confirmed", "confirm_signal"],
    ["ambush_dismiss_signal", "dismissed", "dismiss_signal"],
  ])(
    "%s flips only pending rows, audits in-transaction, and returns false otherwise",
    (name, state, auditTool) => {
      const body = functionBody(name);

      expect(body).toContain("update ambush_signals");
      expect(body).toContain(`set review_state = '${state}'`);
      expect(body).toContain(
        "where id = p_signal_id\n    and review_state = 'pending'"
      );
      expect(body).toContain("if not found then\n    return false;");
      expect(body).toContain("insert into audit_log");
      expect(body).toContain(`'ambush_radar', '${auditTool}'`);
      expect(body).toContain("return true;");
    }
  );

  it.each(["ambush_confirm_signal", "ambush_dismiss_signal"])(
    "locks down %s to service_role and postgres",
    (name) => {
      expect(migration).toContain(
        `revoke all on function ${name}(uuid, text) from public;`
      );
      expect(migration).toContain(
        `grant execute on function ${name}(uuid, text)\n  to service_role, postgres;`
      );
    }
  );
});
