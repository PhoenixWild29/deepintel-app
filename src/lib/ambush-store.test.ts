import { beforeEach, describe, expect, it, vi } from "vitest";

const { getServiceClientMock } = vi.hoisted(() => ({
  getServiceClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: getServiceClientMock,
}));

const { getAmbushCategories, latestActivationByCategory, latestConfirmedRightsBySignal,
  reviewAmbushSignal, rollUpMarkets } = await import(
  "./ambush-store"
);

function setDatabaseResults(
  categoriesResult: { data: unknown[] | null; error: unknown },
  signalsResult: { data: unknown[] | null; error: unknown },
  assetsResult: { data: unknown[] | null; error: unknown } = { data: [], error: null },
  readingsResult: { data: unknown[] | null; error: unknown } = { data: [], error: null },
  marketsResult: { data: unknown[] | null; error: unknown } = { data: [], error: null },
  activationsResult: { data: unknown[] | null; error: unknown } = { data: [], error: null },
  rightsResult: { data: unknown[] | null; error: unknown } = { data: [], error: null }
) {
  const categoryOrder = vi.fn().mockResolvedValue(categoriesResult);
  const signalOrder = vi.fn().mockResolvedValue(signalsResult);
  const categorySelect = vi.fn(() => ({ order: categoryOrder }));
  const signalSelect = vi.fn(() => ({ order: signalOrder }));
  const assetSelect = vi.fn().mockResolvedValue(assetsResult);
  const readingOrder = vi.fn().mockResolvedValue(readingsResult);
  const readingSelect = vi.fn(() => ({ order: readingOrder }));
  const marketSelect = vi.fn().mockResolvedValue(marketsResult);
  const activationOrder = vi.fn().mockResolvedValue(activationsResult);
  const activationSelect = vi.fn(() => ({ order: activationOrder }));
  const rightsOrder = vi.fn().mockResolvedValue(rightsResult);
  const rightsEq = vi.fn(() => ({ order: rightsOrder }));
  const rightsSelect = vi.fn(() => ({ eq: rightsEq }));
  const from = vi.fn((table: string) => {
    if (table === "ambush_categories") return { select: categorySelect };
    if (table === "ambush_signals") return { select: signalSelect };
    if (table === "ambush_signal_assets") return { select: assetSelect };
    if (table === "mindshare_readings") return { select: readingSelect };
    if (table === "ambush_market_presence") return { select: marketSelect };
    if (table === "activation_readings") return { select: activationSelect };
    if (table === "ambush_rights_assessments") return { select: rightsSelect };
    throw new Error(`Unexpected table: ${table}`);
  });

  getServiceClientMock.mockReturnValue({ from });

  return { from, categorySelect, signalSelect, assetSelect, readingSelect, marketSelect,
    activationSelect, rightsSelect, categoryOrder, signalOrder, readingOrder,
    activationOrder, rightsOrder };
}

describe("getAmbushCategories", () => {
  beforeEach(() => vi.clearAllMocks());

  it("maps database rows into ordered component categories", async () => {
    const queries = setDatabaseResults(
      {
        data: [
          {
            id: "payments",
            label: "PAYMENTS",
            property: "FIFA World Cup 2026",
            official: "Visa",
            headline_num: "12.9%",
            headline_text: "share of voice captured by a non-sponsor",
            bars: [{ label: "Visa", widthPct: 23 }],
            activation: { quality: "diluted" },
          },
          {
            id: "beer",
            label: "BEER",
            property: "FIFA World Cup",
            official: "Budweiser",
            headline_num: "+558%",
            headline_text: "Bavaria beat Budweiser",
            bars: null,
            activation: null,
          },
        ],
        error: null,
      },
      {
        data: [
          {
            id: "signal-uuid",
            slug: "pay-mc",
            category_id: "payments",
            ambusher: "Mastercard",
            official: "Visa",
            grade: "strongest",
            confidence: "0.91",
            usage_type: "Bank spend-race",
            assets: "Travel packages",
            geography: "MENA",
            platform: "Retail-bank co-marketing",
            headline: "Mastercard campaign",
            summary: "Summary",
            reasoning: "Reasoning",
            provenance: [
              { channel: "Riad Bank", verified: true, note: "Owned page" },
            ],
            corroboration: "Corroborated",
            calibration: "Calibrated",
            review_state: "confirmed",
          },
        ],
        error: null,
      },
      {
        data: [{
          signal_id: "signal-uuid", kind: "image", url: "https://cdn.test/creative.jpg",
          caption: "Campaign creative", source_channel: "press.test", verified: false,
          captured_at: "2026-07-16T12:00:00Z",
        }],
        error: null,
      },
      {
        data: [
          { category_id: "payments", pct_correct: "45", territory: "US", method: "survey", reading_date: "2026-07-01", sample_size: 200 },
          { category_id: "payments", pct_correct: "61", territory: "US", method: "survey", reading_date: "2026-07-10", sample_size: 400 },
        ],
        error: null,
      },
      { data: [], error: null },
      { data: [{ category_id: "payments", headline: "Current Visa activation", assets: "Assets",
        landing: "Landing", quality: "strong", integration_score: "82", placement_count: "24",
        reading_date: "2026-07-11" }], error: null },
      { data: [{ ambush_signal_id: "signal-uuid", proposed_strength: "strong",
        reasoning: "Category-exclusive conflict recorded.", conflict_category: "financial_services",
        conflicting_sponsorship_id: "visa-deal", review_status: "confirmed",
        reviewed_at: "2026-08-09T12:00:00Z", created_at: "2026-08-09T11:00:00Z" }], error: null }
    );

    await expect(getAmbushCategories()).resolves.toEqual([
      {
        id: "payments",
        label: "PAYMENTS",
        property: "FIFA World Cup 2026",
        official: "Visa",
        headlineNum: "12.9%",
        headlineText: "share of voice captured by a non-sponsor",
        bars: [{ label: "Visa", widthPct: 23 }],
        activation: { headline: "Current Visa activation", assets: "Assets", landing: "Landing",
          quality: "strong", integration_score: 82, placement_count: 24, reading_date: "2026-07-11" },
        attribution: { pct_correct: 61, territory: "US", method: "survey", reading_date: "2026-07-10", sample_size: 400 },
        markets: { order: [], byMarket: {} },
        signals: [
          {
            id: "pay-mc",
            recordId: "signal-uuid",
            ambusher: "Mastercard",
            official: "Visa",
            grade: "strongest",
            confidence: 0.91,
            usageType: "Bank spend-race",
            assets: "Travel packages",
            geography: "MENA",
            platform: "Retail-bank co-marketing",
            headline: "Mastercard campaign",
            summary: "Summary",
            reasoning: "Reasoning",
            provenance: [
              { channel: "Riad Bank", verified: true, note: "Owned page" },
            ],
            corroboration: "Corroborated",
            calibration: "Calibrated",
            reviewState: "confirmed",
            media_assets: [{
              kind: "image", url: "https://cdn.test/creative.jpg",
              caption: "Campaign creative", source_channel: "press.test",
              verified: false, captured_at: "2026-07-16T12:00:00Z",
            }],
            rightsAssessment: {
              strength: "strong", reasoning: "Category-exclusive conflict recorded.",
              conflictCategory: "financial_services", conflictingSponsorshipId: "visa-deal",
              reviewedAt: "2026-08-09T12:00:00Z",
            },
          },
        ],
      },
      {
        id: "beer",
        label: "BEER",
        property: "FIFA World Cup",
        official: "Budweiser",
        headlineNum: "+558%",
        headlineText: "Bavaria beat Budweiser",
        bars: [],
        activation: {},
        attribution: null,
        markets: { order: [], byMarket: {} },
        signals: [],
      },
    ]);

    expect(queries.from).toHaveBeenCalledWith("ambush_categories");
    expect(queries.from).toHaveBeenCalledWith("ambush_signals");
    expect(queries.from).toHaveBeenCalledWith("ambush_signal_assets");
    expect(queries.from).toHaveBeenCalledWith("mindshare_readings");
    expect(queries.from).toHaveBeenCalledWith("ambush_market_presence");
    expect(queries.from).toHaveBeenCalledWith("activation_readings");
    expect(queries.from).toHaveBeenCalledWith("ambush_rights_assessments");
    expect(queries.categorySelect).toHaveBeenCalledWith("*");
    expect(queries.signalSelect).toHaveBeenCalledWith("*");
    expect(queries.assetSelect).toHaveBeenCalledWith(
      "signal_id, kind, url, caption, source_channel, verified, captured_at"
    );
    expect(queries.readingSelect).toHaveBeenCalledWith(
      "category_id, pct_correct, territory, method, reading_date, sample_size"
    );
    expect(queries.readingOrder).toHaveBeenCalledWith("reading_date", {
      ascending: false,
    });
    expect(queries.marketSelect).toHaveBeenCalledWith(
      "category_id, brand, market, intensity, note"
    );
    expect(queries.activationSelect).toHaveBeenCalledWith(
      "category_id, headline, assets, landing, quality, integration_score, placement_count, reading_date"
    );
    expect(queries.activationOrder).toHaveBeenCalledWith("reading_date", { ascending: false });
    expect(queries.rightsOrder).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(queries.categoryOrder).toHaveBeenCalledWith("sort_order", {
      ascending: true,
    });
    expect(queries.signalOrder).toHaveBeenCalledWith("sort_order", {
      ascending: true,
    });
  });

  it("throws a category query error", async () => {
    const error = new Error("category query failed");
    setDatabaseResults({ data: null, error }, { data: [], error: null });

    await expect(getAmbushCategories()).rejects.toBe(error);
  });

  it("uses the database id as the client id for a live signal without a seed slug", async () => {
    setDatabaseResults(
      {
        data: [
          {
            id: "payments",
            label: "PAYMENTS",
            property: "FIFA World Cup 2026",
            official: "Visa",
            headline_num: "12.9%",
            headline_text: "share of voice",
            bars: [],
            activation: {},
          },
        ],
        error: null,
      },
      {
        data: [
          {
            id: "11111111-1111-4111-8111-111111111111",
            slug: null,
            category_id: "payments",
            ambusher: "Example Bank",
            official: "Visa",
            grade: "strong",
            confidence: 0.8,
            usage_type: "Fan promotion",
            assets: "World Cup themed creative",
            geography: "US",
            platform: "Social",
            headline: "Example Bank launches fan campaign",
            summary: "A source-fed live signal.",
            reasoning: "The item names the campaign.",
            provenance: [],
            corroboration: "Established press coverage.",
            calibration: "",
            review_state: "pending",
          },
        ],
        error: null,
      }
    );

    const categories = await getAmbushCategories();

    expect(categories[0].signals[0]).toMatchObject({
      id: "11111111-1111-4111-8111-111111111111",
      recordId: "11111111-1111-4111-8111-111111111111",
      ambusher: "Example Bank",
      reviewState: "pending",
      media_assets: [],
      rightsAssessment: null,
    });
  });

  it("throws a signal query error", async () => {
    const error = new Error("signal query failed");
    setDatabaseResults({ data: [], error: null }, { data: null, error });

    await expect(getAmbushCategories()).rejects.toBe(error);
  });

  it("throws an asset query error", async () => {
    const error = new Error("asset query failed");
    setDatabaseResults(
      { data: [], error: null },
      { data: [], error: null },
      { data: null, error }
    );
    await expect(getAmbushCategories()).rejects.toBe(error);
  });

  it("attaches rolled-up markets", async () => {
    setDatabaseResults(
      { data: [{ id: "beer", label: "BEER", property: "World Cup", official: "Budweiser", headline_num: "+558%", headline_text: "buzz", bars: [], activation: {} }], error: null },
      { data: [], error: null }, { data: [], error: null }, { data: [], error: null },
      { data: [{ category_id: "beer", brand: "Modelo", market: "mia", intensity: "5", note: "Leader" }], error: null }
    );
    const categories = await getAmbushCategories();
    expect(categories[0].markets.byMarket.mia).toMatchObject({
      label: "Miami", score: 5, brands: [{ brand: "Modelo", intensity: 5, note: "Leader" }],
    });
  });
});

describe("latestConfirmedRightsBySignal", () => {
  it("hides an older confirmation when the latest append-only assessment is pending", () => {
    const rows = [
      { ambush_signal_id: "signal", proposed_strength: "strong" as const,
        reasoning: "New proposal", conflict_category: "financial_services",
        conflicting_sponsorship_id: "deal", review_status: "review_pending" as const,
        reviewed_at: null, created_at: "2026-08-10T00:00:00Z" },
      { ambush_signal_id: "signal", proposed_strength: "weak" as const,
        reasoning: "Old confirmation", conflict_category: null,
        conflicting_sponsorship_id: null, review_status: "confirmed" as const,
        reviewed_at: "2026-08-09T00:00:00Z", created_at: "2026-08-09T00:00:00Z" },
    ];
    expect(latestConfirmedRightsBySignal(rows).has("signal")).toBe(false);
  });
});

describe("rollUpMarkets", () => {
  it("uses fixed host ordering, sums scores, and sorts brands by intensity", () => {
    const markets = rollUpMarkets([
      { category_id: "beer", brand: "Corona", market: "mia", intensity: 4, note: "" },
      { category_id: "beer", brand: "Modelo", market: "mia", intensity: "5", note: "Leader" },
    ]);
    expect(markets.order).toEqual(["la", "sf", "sea", "kc", "dal", "hou", "atl", "mia", "nyc", "phi", "bos"]);
    expect(markets.byMarket.mia).toEqual({
      label: "Miami", score: 9,
      brands: [
        { brand: "Modelo", intensity: 5, note: "Leader" },
        { brand: "Corona", intensity: 4, note: "" },
      ],
    });
    expect(rollUpMarkets([])).toEqual({ order: [], byMarket: {} });
  });
});

describe("latestActivationByCategory", () => {
  it("keeps the latest reading per category and converts numeric fields", () => {
    const latest = latestActivationByCategory([
      { category_id: "beer", headline: "Old", assets: "", landing: "", quality: "at_risk",
        integration_score: 20, placement_count: 2, reading_date: "2026-07-01" },
      { category_id: "beer", headline: "New", assets: "Assets", landing: "Landing", quality: "diluted",
        integration_score: "30", placement_count: "4", reading_date: "2026-07-10" },
    ]);
    expect(latest.get("beer")).toMatchObject({ headline: "New", integration_score: 30, placement_count: 4 });
    expect(latestActivationByCategory([]).size).toBe(0);
  });
});

describe("reviewAmbushSignal", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([
    ["confirm", "ambush_confirm_signal"],
    ["dismiss", "ambush_dismiss_signal"],
  ] as const)(
    "calls the %s RPC and returns true for a pending signal",
    async (action, fn) => {
      const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
      getServiceClientMock.mockReturnValue({ rpc });

      await expect(
        reviewAmbushSignal(
          "11111111-1111-4111-8111-111111111111",
          action,
          "steve"
        )
      ).resolves.toBe(true);

      expect(rpc).toHaveBeenCalledWith(fn, {
        p_signal_id: "11111111-1111-4111-8111-111111111111",
        p_reviewer_persona_id: "steve",
      });
    }
  );

  it("returns false when the RPC reports an already-resolved signal", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
    getServiceClientMock.mockReturnValue({ rpc });

    await expect(
      reviewAmbushSignal(
        "11111111-1111-4111-8111-111111111111",
        "confirm",
        "steve"
      )
    ).resolves.toBe(false);
  });

  it("throws RPC errors", async () => {
    const error = new Error("review RPC failed");
    const rpc = vi.fn().mockResolvedValue({ data: null, error });
    getServiceClientMock.mockReturnValue({ rpc });

    await expect(
      reviewAmbushSignal(
        "11111111-1111-4111-8111-111111111111",
        "dismiss",
        "steve"
      )
    ).rejects.toBe(error);
  });
});
