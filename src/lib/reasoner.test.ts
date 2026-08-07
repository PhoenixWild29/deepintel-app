import { describe, it, expect, vi, beforeEach } from "vitest";
import type { RawItem } from "@/types";

// Hoisted mock fns so the (hoisted) vi.mock factories below can reference
// them without hitting the temporal-dead-zone footgun.
const { scoreItemMock, embedManyMock, fromMock, detectAmbushSignalsMock } = vi.hoisted(() => ({
  scoreItemMock: vi.fn(),
  embedManyMock: vi.fn(),
  fromMock: vi.fn(),
  detectAmbushSignalsMock: vi.fn(),
}));
const { assessAmbushRightsMock } = vi.hoisted(() => ({ assessAmbushRightsMock: vi.fn() }));

// The three load-bearing seams.
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => ({ from: fromMock }) }));
vi.mock("@/lib/claude", () => ({ scoreItem: (i: RawItem) => scoreItemMock(i) }));
vi.mock("@/lib/embeddings", () => ({ embedMany: (x: string[]) => embedManyMock(x) }));

// Best-effort post-upsert tail — neutralized so nothing reaches the network
// and no assertion depends on it.
vi.mock("@/lib/briefing-compute", () => ({
  computeBriefingForPersona: vi.fn(async () => null),
  utcDateString: () => "2026-06-14",
}));
vi.mock("@/lib/morning-brief", () => ({ generateMorningBrief: vi.fn() }));
vi.mock("@/lib/account-resolver", () => ({
  resolveAccountsForItems: vi.fn(async () => ({ links_inserted: 0, errors: 0 })),
}));
vi.mock("@/lib/owner-recommender", () => ({
  recommendOwnersForItems: vi.fn(async () => ({ recommendations_written: 0, errors: 0 })),
}));
vi.mock("@/lib/knowledge-pr-newswire-mirror", () => ({
  mirrorPrNewswireToCorpus: vi.fn(async () => ({ scanned: 0, inserted: 0, skipped_existing: 0, errors: 0 })),
}));
vi.mock("@/lib/sponsorship-resolver", () => ({
  resolveSponsorshipEntities: vi.fn(async () => ({ scanned: 0 })),
}));
vi.mock("@/lib/ambush-detector", () => ({
  detectAmbushSignals: detectAmbushSignalsMock,
}));
vi.mock("@/lib/ambush-rights-classifier", () => ({
  assessAmbushRightsForItems: assessAmbushRightsMock,
}));
vi.mock("@/lib/activation-classifier", () => ({
  classifyActivationSignals: vi.fn(async () => ({ scanned: 0 })),
}));
vi.mock("@/lib/relationship-resolver", () => ({
  resolveRelationshipCandidates: vi.fn(async () => ({ scanned: 0 })),
}));

import {
  MAX_PER_RUN,
  SCORING_TIER_RESERVATIONS,
  reasonAndStore,
  selectItemsForScoring,
} from "@/lib/reasoner";

interface DbResult {
  data?: unknown;
  error?: { message: string } | null;
}
interface QueryBuilder {
  select(cols: string): QueryBuilder;
  in(col: string, values: string[]): Promise<DbResult>;
  upsert(rows: unknown[]): Promise<DbResult>;
}

// Build a chainable Supabase stub. reasonAndStore issues three query shapes,
// all on the "items" table:
//   .select("external_id").in("external_id", chunk)  -> dedup pre-check
//   .upsert(rows, opts)                              -> bulk insert
//   .select("id, external_id").in("external_id", ids) -> post-upsert id refetch
// The dedup select and the refetch select are distinguished by whether the
// column list starts with "id" ("external_id" does NOT — it merely contains
// the substring, hence startsWith, not includes).
function makeSupaStub(opts: {
  selectIn: (cols: string, values: string[]) => DbResult;
  upsert?: (rows: unknown[]) => DbResult;
}): void {
  fromMock.mockImplementation(() => {
    let cols = "";
    const builder: QueryBuilder = {
      select(c: string) {
        cols = c;
        return builder;
      },
      in(_col: string, values: string[]) {
        return Promise.resolve(opts.selectIn(cols, values));
      },
      upsert(rows: unknown[]) {
        return Promise.resolve(opts.upsert ? opts.upsert(rows) : { error: null });
      },
    };
    return builder;
  });
}

const isRefetch = (cols: string) => cols.trim().startsWith("id");

function rawItem(id: string, priority_tier?: 1 | 2 | 3, source = "google_news"): RawItem {
  return {
    external_id: id,
    source,
    source_category: "news",
    source_name: "Test",
    url: `https://example.com/${id}`,
    headline: `Headline ${id}`,
    raw_summary: "raw",
    published_at: "2026-06-14T00:00:00Z",
    tags: [],
    priority_tier,
  };
}

function okScore() {
  return {
    ai_summary: "summary",
    ai_actions: { steve: "do x" },
    severity: "medium",
    source_category: "news",
    persona_relevance: ["steve"],
    tags: ["t"],
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  scoreItemMock.mockResolvedValue(okScore());
  detectAmbushSignalsMock.mockResolvedValue({ scanned: 0 });
  assessAmbushRightsMock.mockResolvedValue({ scanned: 0 });
  embedManyMock.mockImplementation(async (xs: string[]) => xs.map(() => [0.1, 0.2, 0.3]));
  // Default: dedup finds nothing existing; upsert succeeds; refetch echoes ids.
  makeSupaStub({
    selectIn: (cols, values) =>
      isRefetch(cols)
        ? { data: values.map((v) => ({ id: `id-${v}`, external_id: v })), error: null }
        : { data: [], error: null },
  });
});

describe("reasonAndStore", () => {
  it("(a) skips items whose external_id already exists (dedup)", async () => {
    makeSupaStub({
      selectIn: (cols, values) =>
        isRefetch(cols)
          ? { data: values.map((v) => ({ id: `id-${v}`, external_id: v })), error: null }
          : { data: [{ external_id: "a" }, { external_id: "b" }], error: null },
    });
    const res = await reasonAndStore([rawItem("a"), rawItem("b"), rawItem("c")]);
    expect(res.skipped_existing).toBe(2);
    expect(scoreItemMock).toHaveBeenCalledTimes(1); // only "c" is new
    expect(res.inserted).toBe(1);
    expect(detectAmbushSignalsMock).toHaveBeenCalledWith(["id-c"], expect.anything());
    expect(assessAmbushRightsMock).toHaveBeenCalledWith(["id-c"], expect.anything());
  });

  it("(b) all-items-fail: errors === N, sample_error set, inserted === 0", async () => {
    scoreItemMock.mockRejectedValue(new Error("Anthropic credit exhausted"));
    const res = await reasonAndStore([rawItem("a"), rawItem("b"), rawItem("c")]);
    expect(res.errors).toBe(3);
    expect(res.scored).toBe(0);
    expect(res.inserted).toBe(0);
    expect(res.sample_error).toContain("Anthropic credit exhausted");
    expect(res.failure_reason).toBe("unknown");
  });

  it("reports the dominant classified Claude failure for the run", async () => {
    scoreItemMock.mockImplementation((item: RawItem) => {
      const failure_reason = item.external_id === "c" ? "anthropic_auth" : "anthropic_quota";
      return Promise.reject(Object.assign(new Error("Claude request failed"), { failure_reason }));
    });

    const res = await reasonAndStore([rawItem("a"), rawItem("b"), rawItem("c")]);

    expect(res.errors).toBe(3);
    expect(res.failure_reason).toBe("anthropic_quota");
  });

  it("reports quota when generic failures outnumber a classified quota failure", async () => {
    scoreItemMock.mockImplementation((item: RawItem) => {
      const failure_reason = item.external_id === "d" ? "anthropic_quota" : "unknown";
      return Promise.reject(Object.assign(new Error("Claude request failed"), { failure_reason }));
    });

    const res = await reasonAndStore([
      rawItem("a"), rawItem("b"), rawItem("c"), rawItem("d"),
    ]);

    expect(res.errors).toBe(4);
    expect(res.failure_reason).toBe("anthropic_quota");
  });

  it("uses authentication as the classified-reason tiebreaker", async () => {
    scoreItemMock.mockImplementation((item: RawItem) => {
      const failure_reason = item.external_id === "a" ? "anthropic_auth" : "anthropic_quota";
      return Promise.reject(Object.assign(new Error("Claude request failed"), { failure_reason }));
    });

    const res = await reasonAndStore([rawItem("a"), rawItem("b")]);

    expect(res.failure_reason).toBe("anthropic_auth");
  });

  it("(c) caps scoring at MAX_PER_RUN (55) even with more new items", async () => {
    const items = Array.from({ length: 70 }, (_, i) => rawItem(`x${i}`));
    const res = await reasonAndStore(items);
    expect(scoreItemMock).toHaveBeenCalledTimes(55);
    expect(res.scored).toBe(55);
    expect(res.inserted).toBe(55);
  });

  it("keeps all three protected Tier 1 lanes when all three tiers overflow", () => {
    const items = [
      ...Array.from({ length: 9 }, (_, i) => rawItem(`focus-${i}`, 1, "focus_area_news")),
      ...Array.from({ length: 8 }, (_, i) => rawItem(`anchor-${i}`, 1, "anchor_sponsor_news")),
      ...Array.from({ length: 22 }, (_, i) => rawItem(`competitor-${i}`, 1, "competitor_intel_news")),
      ...Array.from({ length: 25 }, (_, i) => rawItem(`tier1-${i}`, 1, "tier1_bulk")),
      ...Array.from({ length: 20 }, (_, i) => rawItem(`tier2-${i}`, 2, "tier2")),
      ...Array.from({ length: 10 }, (_, i) => rawItem(`tier3-${i}`, 3, "tier3")),
    ];

    const selected = selectItemsForScoring(items);

    expect(selected).toHaveLength(MAX_PER_RUN);
    expect(selected.filter((item) => item.priority_tier === 1)).toHaveLength(SCORING_TIER_RESERVATIONS[1]);
    expect(selected.filter((item) => item.priority_tier === 2)).toHaveLength(SCORING_TIER_RESERVATIONS[2]);
    expect(selected.filter((item) => item.priority_tier === 3)).toHaveLength(SCORING_TIER_RESERVATIONS[3]);
    expect(selected.filter((item) => item.source === "focus_area_news")).toHaveLength(9);
    expect(selected.filter((item) => item.source === "anchor_sponsor_news")).toHaveLength(8);
    expect(selected.filter((item) => item.source === "competitor_intel_news")).toHaveLength(22);
    expect(SCORING_TIER_RESERVATIONS[2]).toBe(12);
    expect(SCORING_TIER_RESERVATIONS[3]).toBe(4);
  });

  it("selects google and NCAA before zero-yield wires when Tier 3 overflows", () => {
    const items = [
      ...Array.from({ length: 45 }, (_, i) => rawItem(`tier1-${i}`, 1, "tier1")),
      ...Array.from({ length: 20 }, (_, i) => rawItem(`tier2-${i}`, 2, "tier2")),
      rawItem("google", 3, "google_news"),
      rawItem("ncaa", 3, "ncaa_news"),
      rawItem("globe", 3, "globe_newswire"),
      rawItem("pr", 3, "pr_newswire"),
      rawItem("nba", 3, "nba_pr"),
    ];

    const selectedTier3 = selectItemsForScoring(items)
      .filter((item) => item.priority_tier === 3);

    expect(selectedTier3.map((item) => item.source)).toEqual([
      "google_news",
      "ncaa_news",
      "globe_newswire",
      "pr_newswire",
    ]);
  });

  it("keeps tier reservations equal to MAX_PER_RUN", () => {
    expect(Object.values(SCORING_TIER_RESERVATIONS).reduce((sum, value) => sum + value, 0))
      .toBe(MAX_PER_RUN);
  });

  it("(d) embeddings failure still upserts items with null embedding", async () => {
    embedManyMock.mockResolvedValue([]); // empty → each row's embedding falls back to null
    let upsertedRows: unknown[] = [];
    makeSupaStub({
      selectIn: (cols, values) =>
        isRefetch(cols)
          ? { data: values.map((v) => ({ id: `id-${v}`, external_id: v })), error: null }
          : { data: [], error: null },
      upsert: (rows) => {
        upsertedRows = rows;
        return { error: null };
      },
    });
    const res = await reasonAndStore([rawItem("a"), rawItem("b")]);
    expect(res.inserted).toBe(2);
    expect(upsertedRows).toHaveLength(2);
    expect(upsertedRows.every((r) => (r as { embedding: unknown }).embedding === null)).toBe(true);
  });

  it("(e) aborts scoring if every dedup chunk fails", async () => {
    makeSupaStub({
      selectIn: () => ({ data: null, error: { message: "dedup unavailable" } }),
    });
    const res = await reasonAndStore([rawItem("a"), rawItem("b")]);
    expect(scoreItemMock).not.toHaveBeenCalled();
    expect(res.errors).toBe(1);
    expect(res.inserted).toBe(0);
    expect(res.sample_error).toContain("dedup unavailable");
    expect(res.dedup_errors).toEqual(["dedup chunk 0: dedup unavailable"]);
  });
});
