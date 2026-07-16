import { beforeEach, describe, expect, it, vi } from "vitest";

const { claudeCreateMock, captureSignalAssetsMock } = vi.hoisted(() => ({
  claudeCreateMock: vi.fn(),
  captureSignalAssetsMock: vi.fn(),
}));

vi.mock("@/lib/ambush-asset-capture", () => ({
  captureSignalAssets: captureSignalAssetsMock,
}));

vi.mock("@/lib/claude", () => ({
  claude: { messages: { create: claudeCreateMock } },
  MODEL: "test-model",
  SYSTEM_PROMPT: "cached-system-prompt",
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(),
}));

import {
  AMBUSH_CLASSIFIER_VERBATIM_SYSTEM_PROMPT,
  ambushDetectorTestHooks,
  detectAmbushSignals,
  parseAmbushClassifierResponse,
} from "@/lib/ambush-detector";

interface FixtureRow {
  [key: string]: unknown;
}

interface FixtureData {
  ambush_categories?: FixtureRow[];
  ambush_signals?: FixtureRow[];
  ambush_watchlist?: FixtureRow[];
  items?: FixtureRow[];
  readErrors?: Record<string, { message: string; code?: string }>;
}

function makeSupaFixture(data: FixtureData) {
  const inserts: Record<string, FixtureRow[]> = {};
  const tableData: Record<string, FixtureRow[]> = {
    ambush_categories: data.ambush_categories ?? [],
    ambush_signals: data.ambush_signals ?? [],
    ambush_watchlist: data.ambush_watchlist ?? [],
    items: data.items ?? [],
    audit_log: [],
  };
  const readErrors = data.readErrors ?? {};

  function rowsFor(
    table: string,
    filters: Array<{ col: string; values: unknown[] }>
  ) {
    return (tableData[table] ?? []).filter((row) =>
      filters.every((filter) => filter.values.includes(row[filter.col]))
    );
  }

  return {
    inserts,
    client: {
      from(table: string) {
        const filters: Array<{ col: string; values: unknown[] }> = [];
        let lastInserted: FixtureRow | null = null;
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
            const stored = batch.map((row, index) => ({
              ...(table === "ambush_signals" && !row.id
                ? { id: `signal-${(tableData[table] ?? []).length + index + 1}` }
                : {}),
              ...row,
            }));
            lastInserted = stored[0] ?? null;
            inserts[table] = [...(inserts[table] ?? []), ...stored];
            tableData[table] = [...(tableData[table] ?? []), ...stored];
            return builder;
          },
          single() {
            return Promise.resolve({ data: lastInserted, error: null });
          },
          then<TResult1 = unknown, TResult2 = never>(
            onfulfilled?:
              | ((value: {
                  data: FixtureRow[] | null;
                  error: { message: string; code?: string } | null;
                }) =>
                  | TResult1
                  | PromiseLike<TResult1>)
              | null,
            onrejected?:
              | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
              | null
          ) {
            const error = readErrors[table] ?? null;
            return Promise.resolve({
              data: error ? null : rowsFor(table, filters),
              error,
            }).then(onfulfilled, onrejected);
          },
        };
        return builder;
      },
    },
  };
}

const categories = [
  {
    id: "payments",
    label: "PAYMENTS",
    property: "FIFA World Cup 2026",
    official: "Visa",
    context_terms: [],
  },
];

const beerCategory = {
  id: "beer",
  label: "BEER",
  property: "FIFA World Cup",
  official: "Budweiser",
  context_terms: ["soccer", "football", "futbol", "World Cup", "FIFA", "watch party", "match"],
};

const beerWatchlist = [
  {
    category_id: "beer",
    brand: "Modelo",
    aliases: ["Modelo Especial", "Casa Modelo"],
    active: true,
  },
  {
    category_id: "beer",
    brand: "Pabst Blue Ribbon",
    aliases: ["PBR"],
    active: true,
  },
];

const item = (overrides: FixtureRow = {}): FixtureRow => ({
  id: "item-1",
  url: "https://press.test/example-bank-campaign",
  headline: "Example Bank launches FIFA World Cup fan campaign",
  ai_summary:
    "Example Bank is promoting a World Cup spend-to-win campaign through its social channels.",
  source_name: "Established Sports Press",
  published_at: "2026-07-15T12:00:00Z",
  ...overrides,
});

function fixture(overrides: FixtureData = {}) {
  return makeSupaFixture({
    ambush_categories: categories,
    ambush_signals: [],
    items: [item()],
    ...overrides,
  });
}

function verdict(overrides: Record<string, unknown> = {}) {
  return {
    is_ambush: true,
    category_id: "payments",
    ambusher: "Example Bank",
    grade: "strong",
    confidence: 0.82,
    usage_type: "Spend-to-win fan promotion",
    assets: "World Cup themed social creative",
    geography: "United States",
    platform: "Social",
    reasoning:
      "The item says 'FIFA World Cup fan campaign' and 'spend-to-win'. Those phrases connect Example Bank to the property.",
    provenance: [
      {
        channel: "Established Sports Press",
        verified: true,
        note: "Established press report",
      },
    ],
    corroboration: "The source directly describes the brand-led campaign.",
    ...overrides,
  };
}

function mockVerdict(value: Record<string, unknown>) {
  claudeCreateMock.mockResolvedValueOnce({
    content: [{ type: "text", text: JSON.stringify(value) }],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  captureSignalAssetsMock.mockResolvedValue({ captured: 2, status: "ok" });
});

describe("parseAmbushClassifierResponse", () => {
  const ids = new Set(["payments"]);

  it.each([
    ["malformed JSON", "not json"],
    ["extra top-level key", JSON.stringify(verdict({ extra: true }))],
    [
      "missing top-level key",
      JSON.stringify(
        Object.fromEntries(
          Object.entries(verdict()).filter(([key]) => key !== "corroboration")
        )
      ),
    ],
    ["mistyped confidence", JSON.stringify(verdict({ confidence: "0.82" }))],
    [
      "extra provenance key",
      JSON.stringify(
        verdict({
          provenance: [
            {
              channel: "Press",
              verified: true,
              note: "Report",
              url: "https://example.com",
            },
          ],
        })
      ),
    ],
  ])("rejects %s", (_label, input) => {
    expect(parseAmbushClassifierResponse(input, ids).status).toBe("parse_error");
  });

  it("drops a category id that was not supplied", () => {
    const parsed = parseAmbushClassifierResponse(
      JSON.stringify(verdict({ category_id: "invented" })),
      ids
    );

    expect(parsed.status).toBe("ok");
    expect(parsed.category_id).toBe("");
  });
});

describe("ambushDetectorTestHooks", () => {
  it("matches tracked property and official names but skips unrelated items", () => {
    expect(
      ambushDetectorTestHooks.hasTrackedProperty(
        item() as never,
        categories as never
      )
    ).toBe(true);
    expect(
      ambushDetectorTestHooks.hasTrackedProperty(
        item({
          headline: "Visa announces quarterly business results",
          ai_summary: "The company discussed its payments strategy.",
        }) as never,
        categories as never
      )
    ).toBe(true);
    expect(
      ambushDetectorTestHooks.hasTrackedProperty(
        item({
          headline: "Technology company announces earnings",
          ai_summary: "Quarterly results exceeded expectations.",
        }) as never,
        categories as never
      )
    ).toBe(false);
  });

  it("requires a competitor brand and category context for watchlist gating", () => {
    const brandAndContext = item({
      headline: "Modelo launches a soccer watch party",
      ai_summary: "The beer brand is activating around the summer tournament.",
    });
    const brandWithoutContext = item({
      headline: "Modelo refreshes its packaging",
      ai_summary: "The beer brand introduced a new can design.",
    });

    expect(
      ambushDetectorTestHooks.trackedMatchKind(
        brandAndContext as never,
        [beerCategory] as never,
        beerWatchlist as never
      )
    ).toBe("watchlist");
    expect(
      ambushDetectorTestHooks.trackedMatchKind(
        brandWithoutContext as never,
        [beerCategory] as never,
        beerWatchlist as never
      )
    ).toBeNull();
  });

  it("matches aliases but never routes the official sponsor through watchlist gating", () => {
    expect(
      ambushDetectorTestHooks.trackedMatchKind(
        item({ headline: "PBR hosts a soccer watch party", ai_summary: "" }) as never,
        [beerCategory] as never,
        beerWatchlist as never
      )
    ).toBe("watchlist");

    const watchlistWithOfficial = [
      ...beerWatchlist,
      { category_id: "beer", brand: "Budweiser", aliases: [], active: true },
    ];
    expect(
      ambushDetectorTestHooks.trackedMatchKind(
        item({ headline: "Budweiser soccer campaign", ai_summary: "" }) as never,
        [beerCategory] as never,
        watchlistWithOfficial as never
      )
    ).toBe("official");
  });
});

describe("detectAmbushSignals", () => {
  it("writes a valid verdict as one pending live signal and one batch audit row", async () => {
    mockVerdict(verdict());
    const supa = fixture();

    const stats = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(stats).toMatchObject({
      scanned: 1,
      skipped_no_property: 0,
      candidates: 1,
      llm_invoked: 1,
      inserted: 1,
      assets_captured: 2,
      not_ambush: 0,
      skipped_existing: 0,
      errors: 0,
    });
    expect(stats.correlation_id).toEqual(expect.any(String));
    expect(supa.inserts.ambush_signals).toHaveLength(1);
    expect(supa.inserts.ambush_signals[0]).toMatchObject({
      slug: null,
      source_item_id: "item-1",
      category_id: "payments",
      ambusher: "Example Bank",
      official: "Visa",
      grade: "strong",
      confidence: 0.82,
      usage_type: "Spend-to-win fan promotion",
      assets: "World Cup themed social creative",
      geography: "United States",
      platform: "Social",
      headline: "Example Bank launches FIFA World Cup fan campaign",
      summary:
        "Example Bank is promoting a World Cup spend-to-win campaign through its social channels.",
      reasoning: expect.stringContaining("spend-to-win"),
      provenance: [
        {
          channel: "Established Sports Press",
          verified: true,
          note: "Established press report",
        },
      ],
      corroboration: "The source directly describes the brand-led campaign.",
      calibration: "",
      review_state: "pending",
      sort_order: 1000,
    });
    expect(supa.inserts.audit_log).toHaveLength(1);
    expect(supa.inserts.audit_log[0]).toMatchObject({
      agent_id: "ambush_detector",
      tool: "detect_ambush_signals",
      args: expect.objectContaining({
        correlation_id: stats.correlation_id,
        inserted: 1,
        assets_captured: 2,
        errors: 0,
      }),
      security_flags: [],
    });

    expect(claudeCreateMock).toHaveBeenCalledTimes(1);
    expect(captureSignalAssetsMock).toHaveBeenCalledWith(
      "signal-1",
      "https://press.test/example-bank-campaign",
      supa.client
    );
    const [request] = claudeCreateMock.mock.calls[0];
    expect(request).toMatchObject({
      model: "test-model",
      temperature: 0,
      system: [
        {
          type: "text",
          text: "cached-system-prompt",
          cache_control: { type: "ephemeral" },
        },
        { type: "text", text: AMBUSH_CLASSIFIER_VERBATIM_SYSTEM_PROMPT },
        {
          type: "text",
          text: expect.stringContaining(
            "replaces any general Reasoner output schema in the cached context"
          ),
        },
      ],
    });
    expect(request.system[2].text).toContain(
      "KNOWN_COMPETITORS lists brands tracked for the category; prefer attributing the ambusher to a listed brand when the item supports it, but never force a match."
    );
    expect(request.messages[0].content).toContain("KNOWN_COMPETITORS (0):\n(none)");
  });

  it("classifies a watchlisted brand only when category context is present", async () => {
    mockVerdict(
      verdict({
        category_id: "beer",
        ambusher: "Modelo",
        usage_type: "Soccer watch party",
      })
    );
    const supa = fixture({
      ambush_categories: [beerCategory],
      ambush_watchlist: beerWatchlist,
      items: [
        item({
          headline: "Modelo launches a soccer watch party",
          ai_summary: "The beer brand is activating around the summer tournament.",
        }),
      ],
    });

    const stats = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(stats).toMatchObject({
      scanned: 1,
      watchlist_matched: 1,
      candidates: 1,
      llm_invoked: 1,
      inserted: 1,
      errors: 0,
    });
    expect(supa.inserts.ambush_signals?.[0]).toMatchObject({
      category_id: "beer",
      ambusher: "Modelo",
      official: "Budweiser",
      review_state: "pending",
    });
    expect(supa.inserts.audit_log?.[0]).toMatchObject({
      args: expect.objectContaining({ watchlist_matched: 1 }),
    });
    const [request] = claudeCreateMock.mock.calls[0];
    expect(request.messages[0].content).toContain("KNOWN_COMPETITORS (2):");
    expect(request.messages[0].content).toContain(
      "category_id: beer; brand: Modelo; aliases: Modelo Especial, Casa Modelo"
    );
    expect(request.messages[0].content).toContain(
      "category_id: beer; brand: Pabst Blue Ribbon; aliases: PBR"
    );
  });

  it("writes no signal for an is_ambush false verdict", async () => {
    mockVerdict(
      verdict({
        is_ambush: false,
        category_id: "",
        ambusher: "",
        grade: "weak",
        confidence: 0,
        usage_type: "",
        assets: "",
        geography: "",
        platform: "",
        reasoning: "",
        provenance: [],
        corroboration: "",
      })
    );
    const supa = fixture();

    const stats = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(stats.not_ambush).toBe(1);
    expect(stats.inserted).toBe(0);
    expect(supa.inserts.ambush_signals).toBeUndefined();
    expect(supa.inserts.audit_log).toHaveLength(1);
  });

  it("deduplicates a second run over the same source item", async () => {
    mockVerdict(verdict());
    const supa = fixture();

    const first = await detectAmbushSignals(["item-1"], supa.client as never);
    const second = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(first.inserted).toBe(1);
    expect(second).toMatchObject({
      scanned: 1,
      skipped_existing: 1,
      candidates: 0,
      llm_invoked: 0,
      inserted: 0,
    });
    expect(claudeCreateMock).toHaveBeenCalledTimes(1);
    expect(supa.inserts.ambush_signals).toHaveLength(1);
    expect(supa.inserts.audit_log).toHaveLength(2);
  });

  it("skips classifier calls when the dedup read is unavailable", async () => {
    const supa = fixture({
      readErrors: {
        ambush_signals: { message: "dedup unavailable", code: "PGRST001" },
      },
    });

    const stats = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(stats).toMatchObject({
      scanned: 1,
      candidates: 0,
      llm_invoked: 0,
      inserted: 0,
      errors: 1,
    });
    expect(claudeCreateMock).not.toHaveBeenCalled();
    expect(supa.inserts.ambush_signals).toBeUndefined();
    expect(supa.inserts.audit_log?.[0]).toMatchObject({
      args: expect.objectContaining({ errors: 1, llm_invoked: 0 }),
    });
  });

  it("keeps property detection fail-soft when the watchlist read is unavailable", async () => {
    mockVerdict(verdict());
    const supa = fixture({
      readErrors: {
        ambush_watchlist: { message: "watchlist unavailable", code: "PGRST001" },
      },
    });

    const stats = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(stats).toMatchObject({
      scanned: 1,
      candidates: 1,
      llm_invoked: 1,
      inserted: 1,
      watchlist_matched: 0,
      errors: 1,
    });
    expect(supa.inserts.audit_log?.[0]).toMatchObject({
      args: expect.objectContaining({ errors: 1, watchlist_matched: 0 }),
    });
  });

  it("skips items with no tracked property before invoking the classifier", async () => {
    const supa = fixture({
      items: [
        item({
          headline: "Technology company announces earnings",
          ai_summary: "Quarterly results exceeded expectations.",
        }),
      ],
    });

    const stats = await detectAmbushSignals(["item-1"], supa.client as never);

    expect(stats).toMatchObject({
      scanned: 1,
      skipped_no_property: 1,
      candidates: 0,
      llm_invoked: 0,
      inserted: 0,
    });
    expect(claudeCreateMock).not.toHaveBeenCalled();
    expect(supa.inserts.ambush_signals).toBeUndefined();
  });

  it("caps classifier calls at 20 while reporting every gated candidate", async () => {
    claudeCreateMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            verdict({
              is_ambush: false,
              category_id: "",
              ambusher: "",
              grade: "weak",
              confidence: 0,
              usage_type: "",
              assets: "",
              geography: "",
              platform: "",
              reasoning: "",
              provenance: [],
              corroboration: "",
            })
          ),
        },
      ],
    });
    const items = Array.from({ length: 25 }, (_, index) =>
      item({ id: `item-${index + 1}` })
    );
    const supa = fixture({ items });

    const stats = await detectAmbushSignals(
      items.map((row) => String(row.id)),
      supa.client as never
    );

    expect(stats).toMatchObject({
      scanned: 25,
      candidates: 25,
      llm_invoked: 20,
      not_ambush: 20,
      inserted: 0,
      errors: 0,
    });
    expect(claudeCreateMock).toHaveBeenCalledTimes(20);
  });

  it("bounds classifier concurrency to four calls", async () => {
    let active = 0;
    let maxActive = 0;
    claudeCreateMock.mockImplementation(async () => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              verdict({
                is_ambush: false,
                category_id: "",
                ambusher: "",
                grade: "weak",
                confidence: 0,
                usage_type: "",
                assets: "",
                geography: "",
                platform: "",
                reasoning: "",
                provenance: [],
                corroboration: "",
              })
            ),
          },
        ],
      };
    });
    const items = Array.from({ length: 20 }, (_, index) =>
      item({ id: `item-${index + 1}` })
    );
    const supa = fixture({ items });

    const stats = await detectAmbushSignals(
      items.map((row) => String(row.id)),
      supa.client as never
    );

    expect(stats.llm_invoked).toBe(20);
    expect(maxActive).toBe(4);
  });

  it("prioritizes property matches over official-name-only candidates", async () => {
    claudeCreateMock.mockResolvedValue({
      content: [
        {
          type: "text",
          text: JSON.stringify(
            verdict({
              is_ambush: false,
              category_id: "",
              ambusher: "",
              grade: "weak",
              confidence: 0,
              usage_type: "",
              assets: "",
              geography: "",
              platform: "",
              reasoning: "",
              provenance: [],
              corroboration: "",
            })
          ),
        },
      ],
    });
    const officialOnly = Array.from({ length: 20 }, (_, index) =>
      item({
        id: `official-${index + 1}`,
        headline: `Visa business update ${index + 1}`,
        ai_summary: "The company discussed its payments strategy.",
      })
    );
    const propertyMatch = item({
      id: "property-last",
      headline: "Example Bank launches FIFA World Cup fan campaign",
    });
    const items = [...officialOnly, propertyMatch];
    const supa = fixture({ items });

    const stats = await detectAmbushSignals(
      items.map((row) => String(row.id)),
      supa.client as never
    );

    expect(stats).toMatchObject({ candidates: 21, llm_invoked: 20 });
    const prompts = claudeCreateMock.mock.calls.map(
      ([request]) => request.messages[0].content as string
    );
    expect(prompts[0]).toContain("Example Bank launches FIFA World Cup fan campaign");
    expect(prompts.some((prompt) => prompt.includes("Visa business update 20"))).toBe(false);
  });
});
