import { beforeEach, describe, expect, it, vi } from "vitest";

const { getServiceClientMock } = vi.hoisted(() => ({ getServiceClientMock: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: getServiceClientMock }));

const { getAmbushLandscape } = await import("./ambush-landscape");

const categories = [
  { id: "payments", label: "PAYMENTS", property: "World Cup", official: "Visa", bars: [],
    activation: { headline: "Seed Visa", quality: "diluted" }, sort_order: 0 },
  { id: "beer", label: "BEER", property: "World Cup", official: "Budweiser", bars: [{ label: "Budweiser" }],
    activation: { headline: "Seed beer", quality: "at_risk" }, sort_order: 2 },
];
const watchlist = [
  { category_id: "beer", brand: "Craft Beer", stratum: "boutique", weight: "0.5", active: true },
  { category_id: "beer", brand: "Guinness", stratum: "strong", weight: 5, active: true },
  { category_id: "beer", brand: "Modelo", stratum: "super", weight: 8, active: true },
  { category_id: "beer", brand: "Corona", stratum: "super", weight: 8, active: true },
  { category_id: "beer", brand: "Inactive", stratum: "super", weight: 8, active: false },
];
const signal = (id: string, category_id: string, ambusher: string) => ({
  id, category_id, ambusher, official: category_id === "beer" ? "Budweiser" : "Visa",
  grade: "strong", confidence: "0.8", usage_type: "Watch party", assets: "Social creative",
  geography: "US", platform: "Social", headline: `${ambusher} campaign`, summary: "Summary",
  reasoning: "Reasoning", provenance: [{ channel: "Press", verified: true, note: "Report" }],
  corroboration: "Corroborated", review_state: "pending",
});
const assets = [{
  signal_id: "sig-beer", kind: "image", url: "https://cdn.test/beer.jpg",
  caption: "Beer campaign", source_channel: "press.test", verified: false,
  captured_at: "2026-07-16T17:00:00Z",
}];
const readings = [{
  category_id: "beer", pct_correct: "61", territory: "US", method: "survey",
  reading_date: "2026-07-10", sample_size: null,
}];
const marketPresence = [
  { category_id: "beer", brand: "Corona", market: "mia", intensity: 4, note: "" },
  { category_id: "beer", brand: "Modelo", market: "mia", intensity: 5, note: "Leader" },
];
const activationReadings = [{ category_id: "beer", headline: "Current beer", assets: "Rights",
  landing: "Needs voice", quality: "at_risk", integration_score: 30, placement_count: 4,
  reading_date: "2026-07-10" }];

function setDatabaseRows() {
  const rows: Record<string, unknown[]> = {
    ambush_categories: categories,
    ambush_watchlist: watchlist,
    ambush_signals: [signal("sig-pay", "payments", "PayPal"), signal("sig-beer", "beer", "Modelo")],
    ambush_signal_assets: assets,
    mindshare_readings: readings,
    ambush_market_presence: marketPresence,
    activation_readings: activationReadings,
    ambush_rights_assessments: [{ ambush_signal_id: "sig-beer",
      proposed_strength: "strong", reasoning: "Category-exclusive conflict recorded.",
      conflict_category: "beer", conflicting_sponsorship_id: "beer-deal",
      review_status: "confirmed", reviewed_at: "2026-07-16T17:30:00Z",
      created_at: "2026-07-16T17:00:00Z" }],
  };
  const from = vi.fn((table: string) => ({
    select: vi.fn(() => table === "ambush_rights_assessments"
      ? { eq: vi.fn(() => ({ order: vi.fn().mockResolvedValue({ data: rows[table], error: null }) })) }
      : table === "mindshare_readings" || table === "activation_readings"
        ? { order: vi.fn().mockResolvedValue({ data: rows[table], error: null }) }
        : Promise.resolve({ data: rows[table], error: null })),
  }));
  getServiceClientMock.mockReturnValue({ from });
  return from;
}

describe("getAmbushLandscape", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-16T18:00:00.000Z"));
  });

  it("assembles the contract, groups signals, and sorts active watchlist rows", async () => {
    const from = setDatabaseRows();
    const result = await getAmbushLandscape();

    expect(from).toHaveBeenCalledTimes(8);
    expect(result.map((entry) => [entry.category.id, entry.signals.map((s) => s.id)])).toEqual([
      ["payments", ["sig-pay"]],
      ["beer", ["sig-beer"]],
    ]);
    expect(result[1]).toEqual({
      category: { id: "beer", label: "BEER", property: "World Cup", official: "Budweiser" },
      attribution: { pct_correct: 61, territory: "US", method: "survey", reading_date: "2026-07-10", sample_size: null },
      activation: { headline: "Current beer", assets: "Rights", landing: "Needs voice",
        quality: "at_risk", integration_score: 30, placement_count: 4, reading_date: "2026-07-10" },
      markets: expect.objectContaining({
        order: ["la", "sf", "sea", "kc", "dal", "hou", "atl", "mia", "nyc", "phi", "bos"],
        byMarket: expect.objectContaining({
          mia: { label: "Miami", score: 9, brands: [
            { brand: "Modelo", intensity: 5, note: "Leader" },
            { brand: "Corona", intensity: 4, note: "" },
          ] },
        }),
      }),
      risk_factor: {
        score: 16, level: "LOW", raw: 21.5, ceiling: 134,
        breakdown: {
          boutique: { count: 1, weight_sum: 0.5 },
          strong: { count: 1, weight_sum: 5 },
          super: { count: 2, weight_sum: 16 },
        },
      },
      share_of_voice: [{ label: "Budweiser" }],
      watchlist: [
        { brand: "Corona", stratum: "super", weight: 8, active: true },
        { brand: "Modelo", stratum: "super", weight: 8, active: true },
        { brand: "Guinness", stratum: "strong", weight: 5, active: true },
        { brand: "Craft Beer", stratum: "boutique", weight: 0.5, active: true },
      ],
      signals: [expect.objectContaining({
        id: "sig-beer", ambusher: "Modelo", confidence: 0.8,
        media_assets: [expect.objectContaining({ url: "https://cdn.test/beer.jpg" })],
        rights_assessment: {
          strength: "strong", reasoning: "Category-exclusive conflict recorded.",
          conflictCategory: "beer", conflictingSponsorshipId: "beer-deal",
          reviewedAt: "2026-07-16T17:30:00Z",
        },
      })],
      generated_at: "2026-07-16T18:00:00.000Z",
    });
    expect(result[0].attribution).toBeNull();
    expect(result[0].activation).toEqual({ headline: "Seed Visa", quality: "diluted" });
    expect(result[0].markets).toEqual({ order: [], byMarket: {} });
  });

  it("defaults signals without captured assets to an empty array", async () => {
    setDatabaseRows();
    const result = await getAmbushLandscape("payments");
    expect(result[0].signals[0].media_assets).toEqual([]);
  });

  it("filters to one category", async () => {
    setDatabaseRows();
    const result = await getAmbushLandscape("beer");
    expect(result).toHaveLength(1);
    expect(result[0].category.id).toBe("beer");
  });

  it("returns an empty array for an unknown category", async () => {
    setDatabaseRows();
    await expect(getAmbushLandscape("unknown")).resolves.toEqual([]);
  });
});
