import { describe, expect, it } from "vitest";
import {
  buildWatchlistQueueRow,
  resolveWatchlistAccount,
  validateCuratedWatchlistInput,
} from "@/lib/curated-watchlist";

const input = {
  name: "Alex Example",
  company: "Acme Sports",
  activity_note: "Announced a new sponsorship responsibility in a public company post.",
  public_source_url: "https://example.com/public-post",
  activity_date: "2026-07-11",
};

describe("curated watchlist entry", () => {
  it("builds a pending People Admin queue row with complete provenance", () => {
    const row = buildWatchlistQueueRow(input, { id: "account-1", canonical_name: "Acme Sports" }, "steve");
    expect(row).toMatchObject({
      candidate_account_id: "account-1",
      candidate_full_name: "Alex Example",
      candidate_public_profile_url: "https://example.com/public-post",
      source_url: "https://example.com/public-post",
      source_label: "Human-curated public watchlist observation",
      review_status: "pending",
      resolver_used_llm: false,
    });
    expect(row.manual_upload_id).toMatch(/^watchlist:[a-f0-9]{32}$/);
    expect(row.candidate_profile_claims).toMatchObject({
      observation_type: "human_curated_watchlist",
      activity_date: "2026-07-11",
      observed_by_persona_id: "steve",
    });
  });

  it("deduplicates the same human observation deterministically", () => {
    const account = { id: "account-1", canonical_name: "Acme Sports" };
    expect(buildWatchlistQueueRow(input, account, "steve").manual_upload_id)
      .toBe(buildWatchlistQueueRow(input, account, "steve").manual_upload_id);
  });

  it("resolves only one exact normalized company match", () => {
    const accounts = [{ id: "a", canonical_name: "Acme Sports" }];
    expect(resolveWatchlistAccount("ACME SPORTS", accounts)?.id).toBe("a");
    expect(resolveWatchlistAccount("Acme", accounts)).toBeNull();
  });

  it("rejects non-public URL schemes and oversized evidence", () => {
    expect(() => validateCuratedWatchlistInput({ ...input, public_source_url: "file:///private/note" })).toThrow(/HTTP/);
    expect(() => validateCuratedWatchlistInput({ ...input, activity_note: "x".repeat(301) })).toThrow(/300/);
  });
});
