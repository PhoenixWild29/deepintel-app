import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  persona: vi.fn(), snapshot: vi.fn(), holder: vi.fn(), edge: vi.fn(),
  sponsorship: vi.fn(), market: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSessionPersona: mocks.persona }));
vi.mock("@/lib/rights-admin-store", () => ({
  EXCLUSIVE_CATEGORIES: ["financial_services", "apparel", "beer"],
  RIGHTS_TERRITORIES: ["global", "worldwide", "us", "ca", "mx", "uk", "eu",
    "emea", "apac", "latam", "mena", "north_america", "other"],
  getRightsAdminSnapshot: mocks.snapshot,
  saveRightsHolder: mocks.holder,
  savePropertyRight: mocks.edge,
  setSponsorshipExclusivity: mocks.sponsorship,
  setAmbushSignalMarket: mocks.market,
}));
const { GET, POST } = await import("./route");

const ID = "11111111-1111-4111-8111-111111111111";
function request(body: Record<string, unknown>) {
  return new NextRequest("https://example.test/api/entity-admin/rights", {
    method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
  });
}

describe("entity-admin rights route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.persona.mockResolvedValue("steve");
    mocks.snapshot.mockResolvedValue({ rights_holders: [], property_rights: [], sponsorships: [],
      signals: [], diagnostics: { category_property_values: [], rights_data_unavailable_assessment_count: 0 } });
  });

  it("requires an admin for reads and writes", async () => {
    for (const [persona, status] of [[null, 401], ["dave", 403]] as const) {
      mocks.persona.mockResolvedValue(persona);
      expect((await GET()).status).toBe(status);
      expect((await POST(request({ action: "set_signal_market" }))).status).toBe(status);
    }
    expect(mocks.snapshot).not.toHaveBeenCalled();
    expect(mocks.market).not.toHaveBeenCalled();
  });

  it("returns the curation snapshot and diagnostics", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      diagnostics: { rights_data_unavailable_assessment_count: 0 },
    });
  });

  it("validates controlled markets and required exclusivity citations", async () => {
    expect((await POST(request({ action: "set_signal_market", signal_id: ID, market: "miami" }))).status).toBe(400);
    expect((await POST(request({ action: "set_sponsorship_exclusivity", sponsorship_id: ID,
      is_category_exclusive: true, exclusive_category: null, source_url: "https://fifa.com" }))).status).toBe(400);
    expect((await POST(request({ action: "set_sponsorship_exclusivity", sponsorship_id: ID,
      is_category_exclusive: false, exclusive_category: "apparel", source_url: "not-a-url" }))).status).toBe(400);
  });

  it("saves and clears an explicit market, triggering reassessment each time", async () => {
    mocks.market
      .mockResolvedValueOnce({ signal: { id: ID, market: "us" }, reassessment: { strongest: 1 } })
      .mockResolvedValueOnce({ signal: { id: ID, market: null }, reassessment: { strong: 1 } });
    const inside = await POST(request({ action: "set_signal_market", signal_id: ID, market: "us" }));
    const cleared = await POST(request({ action: "set_signal_market", signal_id: ID, market: null }));
    expect(await inside.json()).toMatchObject({ signal: { market: "us" }, reassessment: { strongest: 1 } });
    expect(await cleared.json()).toMatchObject({ signal: { market: null }, reassessment: { strong: 1 } });
    expect(mocks.market).toHaveBeenNthCalledWith(1, ID, "us", "steve");
    expect(mocks.market).toHaveBeenNthCalledWith(2, ID, null, "steve");
  });

  it("supports cited rights-holder, property-edge, and sponsorship curation", async () => {
    mocks.holder.mockResolvedValue({ id: ID, canonical_name: "FIFA" });
    mocks.edge.mockResolvedValue({ id: ID, source_url: "https://inside.fifa.com/" });
    mocks.sponsorship.mockResolvedValue({ id: ID, exclusive_category: "beer" });
    expect((await POST(request({ action: "save_rights_holder", canonical_name: "FIFA",
      aliases: [], holder_kind: "governing_association" }))).status).toBe(201);
    expect((await POST(request({ action: "save_property_right", property_id: ID,
      rights_holder_id: ID, role: "governing_association", is_primary: true,
      source_url: "https://inside.fifa.com/" }))).status).toBe(201);
    expect((await POST(request({ action: "set_sponsorship_exclusivity", sponsorship_id: ID,
      is_category_exclusive: true, exclusive_category: "beer", territory: null,
      source_url: "https://inside.fifa.com/" }))).status).toBe(200);
    expect(mocks.holder).toHaveBeenCalled();
    expect(mocks.edge).toHaveBeenCalled();
    expect(mocks.sponsorship).toHaveBeenCalled();
  });
});
