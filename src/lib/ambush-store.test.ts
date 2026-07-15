import { beforeEach, describe, expect, it, vi } from "vitest";

const { getServiceClientMock } = vi.hoisted(() => ({
  getServiceClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: getServiceClientMock,
}));

const { getAmbushCategories, reviewAmbushSignal } = await import(
  "./ambush-store"
);

function setDatabaseResults(
  categoriesResult: { data: unknown[] | null; error: unknown },
  signalsResult: { data: unknown[] | null; error: unknown }
) {
  const categoryOrder = vi.fn().mockResolvedValue(categoriesResult);
  const signalOrder = vi.fn().mockResolvedValue(signalsResult);
  const categorySelect = vi.fn(() => ({ order: categoryOrder }));
  const signalSelect = vi.fn(() => ({ order: signalOrder }));
  const from = vi.fn((table: string) => {
    if (table === "ambush_categories") return { select: categorySelect };
    if (table === "ambush_signals") return { select: signalSelect };
    throw new Error(`Unexpected table: ${table}`);
  });

  getServiceClientMock.mockReturnValue({ from });

  return { from, categorySelect, signalSelect, categoryOrder, signalOrder };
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
      }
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
        activation: { quality: "diluted" },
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
        signals: [],
      },
    ]);

    expect(queries.from).toHaveBeenCalledWith("ambush_categories");
    expect(queries.from).toHaveBeenCalledWith("ambush_signals");
    expect(queries.categorySelect).toHaveBeenCalledWith("*");
    expect(queries.signalSelect).toHaveBeenCalledWith("*");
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
    });
  });

  it("throws a signal query error", async () => {
    const error = new Error("signal query failed");
    setDatabaseResults({ data: [], error: null }, { data: null, error });

    await expect(getAmbushCategories()).rejects.toBe(error);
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
