import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionPersonaMock, fromMock, db } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  fromMock: vi.fn(),
  db: {
    activationRows: [] as Array<Record<string, unknown>>,
    sponsorshipRows: [] as Array<Record<string, unknown>>,
  },
}));

vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => ({ from: fromMock })),
}));

const { GET } = await import("./route");

function makeBuilder(table: string) {
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    in: vi.fn(() => builder),
    order: vi.fn(() => builder),
    limit: vi.fn(() => builder),
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      const data = table === "activation_signals" ? db.activationRows : db.sponsorshipRows;
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    },
  };
  return builder;
}

describe("entity-admin activation queue route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    db.activationRows = [
      {
        id: "act-1",
        brand_id: "brand-1",
        property_id: "property-1",
        status: "review_pending",
      },
    ];
    db.sponsorshipRows = [
      {
        id: "sponsor-1",
        brand_id: "brand-1",
        property_id: "property-1",
        designation: "official_partner",
        designation_text: "Official Partner",
        status: "active",
        start_date: null,
        end_date: null,
        annual_value: null,
        currency: null,
      },
      {
        id: "sponsor-2",
        brand_id: "brand-1",
        property_id: "property-2",
        designation: "official_partner",
        designation_text: "Wrong Property",
        status: "active",
        start_date: null,
        end_date: null,
        annual_value: null,
        currency: null,
      },
    ];
    fromMock.mockImplementation((table: string) => makeBuilder(table));
  });

  it("rejects non-admin personas", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");

    const res = await GET(new Request("https://example.test/api/entity-admin/activations") as never);

    expect(res.status).toBe(403);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("hydrates eligible sponsorships for each activation pair", async () => {
    const res = await GET(
      new Request("https://example.test/api/entity-admin/activations?status=pending") as never
    );

    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.entries).toHaveLength(1);
    expect(json.entries[0].eligible_sponsorships).toEqual([
      expect.objectContaining({ id: "sponsor-1", property_id: "property-1" }),
    ]);
  });
});
