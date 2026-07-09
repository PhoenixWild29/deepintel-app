import { beforeEach, describe, expect, it, vi } from "vitest";

const { claudeCreateMock } = vi.hoisted(() => ({
  claudeCreateMock: vi.fn(),
}));

vi.mock("@/lib/claude", () => ({
  claude: { messages: { create: claudeCreateMock } },
  MODEL: "test-model",
  SYSTEM_PROMPT: "cached-system-prompt",
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(),
}));

import { classifyActivationSignals } from "@/lib/activation-classifier";

interface FixtureRow {
  [key: string]: unknown;
}

interface FixtureData {
  items?: FixtureRow[];
  brands?: FixtureRow[];
  properties?: FixtureRow[];
  sponsorships?: FixtureRow[];
  activation_signals?: FixtureRow[];
}

function makeSupaFixture(data: FixtureData) {
  const inserts: Record<string, FixtureRow[]> = {};
  const tableData: Record<string, FixtureRow[]> = {
    items: data.items ?? [],
    brands: data.brands ?? [],
    properties: data.properties ?? [],
    sponsorships: data.sponsorships ?? [],
    activation_signals: data.activation_signals ?? [],
    audit_log: [],
  };

  function rowsFor(table: string, filters: Array<{ col: string; values: unknown[] }>) {
    return (tableData[table] ?? []).filter((row) =>
      filters.every((filter) => filter.values.includes(row[filter.col]))
    );
  }

  return {
    inserts,
    client: {
      from(table: string) {
        const filters: Array<{ col: string; values: unknown[] }> = [];
        const builder = {
          select() {
            return builder;
          },
          in(col: string, values: unknown[]) {
            filters.push({ col, values });
            return builder;
          },
          eq(col: string, value: unknown) {
            filters.push({ col, values: [value] });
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
            return Promise.resolve({ data: rowsFor(table, filters), error: null }).then(
              onfulfilled,
              onrejected
            );
          },
        };
        return builder;
      },
    },
  };
}

const item = (overrides: FixtureRow = {}): FixtureRow => ({
  id: "item-1",
  headline: "Nike launches in-store promotion around FIFA World Cup",
  raw_summary: "The retail promotion includes store displays and fan offers.",
  ai_summary: "Nike is activating around the World Cup through an in-store campaign.",
  source: "espn",
  source_name: "ESPN",
  url: "https://example.com/item-1",
  published_at: "2026-07-08T12:00:00Z",
  ...overrides,
});

function commonFixture(overrides: FixtureData = {}): FixtureData {
  return {
    items: [item()],
    brands: [{ id: "brand-1", canonical_name: "Nike", aliases: [], is_deleted: false }],
    properties: [
      {
        id: "property-1",
        canonical_name: "FIFA World Cup",
        aliases: ["World Cup"],
        is_deleted: false,
      },
    ],
    sponsorships: [],
    activation_signals: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  claudeCreateMock.mockResolvedValue({
    content: [
      {
        type: "text",
        text: JSON.stringify({
          asset_kind: "outdoor_advertising",
          confidence: 0.77,
          rationale: "billboard",
        }),
      },
    ],
  });
});

describe("classifyActivationSignals", () => {
  it("requires both a canonical brand and property", async () => {
    const fixture = makeSupaFixture(commonFixture({ properties: [] }));

    const stats = await classifyActivationSignals(["item-1"], fixture.client as never);

    expect(stats.scanned).toBe(1);
    expect(stats.skipped_missing_entity).toBe(1);
    expect(fixture.inserts.activation_signals).toBeUndefined();
  });

  it("maps activation keywords to a review_pending activation signal", async () => {
    const fixture = makeSupaFixture(commonFixture());

    const stats = await classifyActivationSignals(["item-1"], fixture.client as never);

    expect(stats.queued_pending).toBe(1);
    expect(claudeCreateMock).not.toHaveBeenCalled();
    const row = fixture.inserts.activation_signals?.[0];
    expect(row).toMatchObject({
      property_id: "property-1",
      brand_id: "brand-1",
      sponsorship_id: null,
      asset_kind: "in_store_promotion",
      status: "review_pending",
      source_item_id: "item-1",
      source_url: "https://example.com/item-1",
      source_label: "ESPN",
      classifier_used_llm: false,
    });
    expect(String(row?.summary).length).toBeLessThanOrEqual(500);
    expect(row?.source_accessed_at).toEqual(expect.any(String));
    expect(row?.correlation_id).toEqual(expect.any(String));
  });

  it("attaches active or rumored sponsorships so sponsor activations are not ambush candidates", async () => {
    const fixture = makeSupaFixture(
      commonFixture({
        sponsorships: [
          {
            id: "sponsorship-1",
            brand_id: "brand-1",
            property_id: "property-1",
            status: "active",
            created_at: "2026-07-01T00:00:00Z",
            is_deleted: false,
          },
        ],
      })
    );

    await classifyActivationSignals(["item-1"], fixture.client as never);

    expect(fixture.inserts.activation_signals?.[0]).toMatchObject({
      sponsorship_id: "sponsorship-1",
    });
    expect(fixture.inserts.sponsorships).toBeUndefined();
    expect(fixture.inserts.sponsorship_activations).toBeUndefined();
  });

  it("uses the LLM only when asset-kind keywords are ambiguous", async () => {
    const fixture = makeSupaFixture(
      commonFixture({
        items: [
          item({
            headline: "Nike billboard and digital campaign targets World Cup fans",
            raw_summary: "The outdoor advertising push includes a social campaign.",
          }),
        ],
      })
    );

    const stats = await classifyActivationSignals(["item-1"], fixture.client as never);

    expect(stats.llm_invoked).toBe(1);
    expect(claudeCreateMock).toHaveBeenCalledTimes(1);
    expect(fixture.inserts.activation_signals?.[0]).toMatchObject({
      asset_kind: "outdoor_advertising",
      classifier_used_llm: true,
      confidence: 0.77,
    });
  });
});
