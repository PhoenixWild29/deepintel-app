import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  join(process.cwd(), "supabase/migrations/0062_owner_override_server_only.sql"),
  "utf8",
)
  .toLowerCase()
  .replace(/--.*$/gm, "")
  .replace(/\s+/g, " ");

describe("0062 owner override server-only migration", () => {
  it("revokes the Supabase default grants by role name", () => {
    expect(sql).toContain(
      "revoke all on function public.record_owner_override(uuid, text, text) from public, anon, authenticated;",
    );
  });

  it("keeps execute for the service role only", () => {
    expect(sql.match(/grant [^;]+;/g)).toEqual([
      "grant execute on function public.record_owner_override(uuid, text, text) to service_role;",
    ]);
  });
});
