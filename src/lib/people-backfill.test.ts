import { beforeEach, describe, expect, it, vi } from "vitest";

const { resolveRelationshipCandidatesMock } = vi.hoisted(() => ({
  resolveRelationshipCandidatesMock: vi.fn(),
}));

vi.mock("@/lib/relationship-resolver", () => ({
  resolveRelationshipCandidates: resolveRelationshipCandidatesMock,
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => {
    throw new Error("test supplies a fixture client");
  }),
}));

import { backfillPeopleBatch } from "@/lib/people-backfill";

interface FixtureRow {
  [key: string]: unknown;
}

interface Filter {
  type: "eq" | "in" | "gte" | "notNull";
  col: string;
  value?: unknown;
  values?: unknown[];
}

function makeResolverStats(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    scanned: 1,
    skipped_personless: 0,
    skipped_seniority: 0,
    skipped_existing_queue: 0,
    audit_only_matches: 0,
    queued_pending: 1,
    llm_invoked: 0,
    llm_failures: 0,
    errors: 0,
    confidence_band_histogram: { high: 1, medium: 0, low: 0, refuse: 0 },
    correlation_id: "resolver-correlation",
    ...overrides,
  };
}

function makeSupaFixture(data: Record<string, FixtureRow[]>) {
  const inserts: Record<string, FixtureRow[]> = {};
  const tableData: Record<string, FixtureRow[]> = {
    relationship_review_queue: [],
    account_people: [],
    items: [],
    item_account_links: [],
    audit_log: [],
    ...data,
  };

  function rowsFor(table: string, filters: Filter[], rangeBounds: { from: number; to: number } | null) {
    let rows = [...(tableData[table] ?? [])];
    for (const filter of filters) {
      if (filter.type === "eq") {
        rows = rows.filter((row) => row[filter.col] === filter.value);
      } else if (filter.type === "in") {
        rows = rows.filter((row) => filter.values?.includes(row[filter.col]) ?? false);
      } else if (filter.type === "gte") {
        rows = rows.filter((row) => String(row[filter.col] ?? "") >= String(filter.value));
      } else if (filter.type === "notNull") {
        rows = rows.filter((row) => row[filter.col] !== null && row[filter.col] !== undefined);
      }
    }
    if (rangeBounds) rows = rows.slice(rangeBounds.from, rangeBounds.to + 1);
    return rows;
  }

  return {
    inserts,
    client: {
      from(table: string) {
        const filters: Filter[] = [];
        let rangeBounds: { from: number; to: number } | null = null;
        const builder = {
          select() {
            return builder;
          },
          eq(col: string, value: unknown) {
            filters.push({ type: "eq", col, value });
            return builder;
          },
          in(col: string, values: unknown[]) {
            filters.push({ type: "in", col, values });
            return builder;
          },
          gte(col: string, value: unknown) {
            filters.push({ type: "gte", col, value });
            return builder;
          },
          not(col: string) {
            filters.push({ type: "notNull", col });
            return builder;
          },
          order() {
            return builder;
          },
          range(from: number, to: number) {
            rangeBounds = { from, to };
            return builder;
          },
          insert(rows: FixtureRow | FixtureRow[]) {
            const batch = Array.isArray(rows) ? rows : [rows];
            inserts[table] = [...(inserts[table] ?? []), ...batch];
            return Promise.resolve({ data: null, error: null });
          },
          then<TResult1 = unknown, TResult2 = never>(
            onfulfilled?: ((value: { data: FixtureRow[]; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ) {
            return Promise.resolve({
              data: rowsFor(table, filters, rangeBounds),
              error: null,
            }).then(onfulfilled, onrejected);
          },
        };
        return builder;
      },
    },
  };
}

const linkedItem = (id: string, publishedAt = "2026-07-01T00:00:00Z"): FixtureRow => ({
  id,
  published_at: publishedAt,
});

beforeEach(() => {
  vi.clearAllMocks();
  // Keep the 30-day fixture window stable as wall-clock time advances.
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-07-15T00:00:00Z"));
  resolveRelationshipCandidatesMock.mockResolvedValue(makeResolverStats());
});

describe("backfillPeopleBatch", () => {
  it("feeds only linked, not-previously-reviewed source items to the resolver", async () => {
    const fixture = makeSupaFixture({
      relationship_review_queue: [{ source_item_id: "seen-item" }],
      account_people: [
        {
          id: "person-1",
          account_id: "acct-1",
          profile_status: "canonical",
          is_deleted: false,
          primary_source_url: null,
          primary_source_label: null,
          primary_source_accessed_at: null,
          seniority: null,
          resolution_status: "manual_imported",
        },
      ],
      items: [linkedItem("seen-item"), linkedItem("fresh-item"), linkedItem("orphan-item")],
      item_account_links: [
        { item_id: "seen-item", account_id: "acct-1" },
        { item_id: "fresh-item", account_id: "acct-1" },
      ],
    });

    const stats = await backfillPeopleBatch(
      { batchSize: 10, maxPages: 1, recentDays: 30 },
      fixture.client as never
    );

    expect(resolveRelationshipCandidatesMock).toHaveBeenCalledWith(["fresh-item"], fixture.client);
    expect(stats.queued).toBe(1);
    expect(stats.skipped_existing_source_item).toBe(1);
    expect(stats.skipped_unlinked_item).toBe(1);
    expect(stats.account_people_missing_order6_metadata).toBe(1);
    expect(fixture.inserts.audit_log).toHaveLength(1);
    expect(fixture.inserts.account_people).toBeUndefined();
    expect(fixture.inserts.relationships).toBeUndefined();
  });

  it("does not call the resolver when the bounded scan finds no eligible items", async () => {
    const fixture = makeSupaFixture({
      account_people: [],
      items: [linkedItem("orphan-item")],
      item_account_links: [],
    });

    const stats = await backfillPeopleBatch(
      { batchSize: 10, maxPages: 1, recentDays: 30 },
      fixture.client as never
    );

    expect(resolveRelationshipCandidatesMock).not.toHaveBeenCalled();
    expect(stats.queued).toBe(0);
    expect(stats.scan_exhausted).toBe(true);
    expect(stats.skipped_unlinked_item).toBe(1);
  });
});
