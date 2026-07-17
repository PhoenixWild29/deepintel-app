import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { personaMock, fromMock, state } = vi.hoisted(() => ({
  personaMock: vi.fn(), fromMock: vi.fn(),
  state: { rows: [] as Record<string, unknown>[], lookup: [] as Record<string, unknown>[],
    inserted: [] as Record<string, unknown>[], updated: [] as Record<string, unknown>[],
    audits: [] as Record<string, unknown>[], filters: [] as Array<[string, unknown]> },
}));
vi.mock("@/lib/auth", () => ({ getSessionPersona: personaMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => ({ from: fromMock }) }));
const { GET, POST } = await import("./route");
const valid = { category_id: "beer", brand: "Modelo", market: "mia", intensity: 5, note: "Miami lead" };
function request(method: "GET" | "POST", body?: Record<string, unknown>, query = "") {
  return new NextRequest(`https://example.test/api/admin/ambush/market-presence${query}`, { method,
    ...(body && { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
}
describe("ambush market-presence route", () => {
  beforeEach(() => {
    vi.clearAllMocks(); personaMock.mockResolvedValue("steve");
    Object.assign(state, { rows: [], lookup: [], inserted: [], updated: [], audits: [], filters: [] });
    fromMock.mockImplementation((table: string) => {
      if (table === "audit_log") return { insert: async (row: Record<string, unknown>) => {
        state.audits.push(row); return { error: null };
      } };
      const query = (result: Record<string, unknown>[]) => ({
        order() { return this; },
        eq(field: string, value: unknown) { state.filters.push([field, value]); return this; },
        then(resolve: (value: unknown) => void) { resolve({ data: result, error: null }); },
      });
      return {
        select: (fields: string) => query(fields === "id, brand" ? state.lookup : state.rows),
        insert: (row: Record<string, unknown>) => { state.inserted.push(row); return {
          select: () => ({ single: async () => ({ data: { id: "presence-1", ...row }, error: null }) }),
        }; },
        update: (row: Record<string, unknown>) => { state.updated.push(row); return {
          eq: (_field: string, id: unknown) => ({ select: () => ({ single: async () =>
            ({ data: { id, ...valid, ...row }, error: null }) }) }),
        }; },
      };
    });
  });
  it("enforces the admin write gate", async () => {
    for (const [persona, status] of [[null, 401], ["dave", 403]] as const) {
      personaMock.mockResolvedValue(persona);
      expect((await POST(request("POST", valid))).status).toBe(status);
    }
    expect(fromMock).not.toHaveBeenCalled();
  });
  it("rejects unknown keys, invalid markets, and invalid intensities", async () => {
    for (const [body, field] of [
      [{ ...valid, market: "chi" }, "market"], [{ ...valid, intensity: 0 }, "intensity"],
      [{ ...valid, intensity: 6 }, "intensity"], [{ ...valid, intensity: 2.5 }, "intensity"],
      [{ ...valid, surprise: true }, "surprise"],
    ] as const) {
      const response = await POST(request("POST", body));
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain(field);
    }
    expect(fromMock).not.toHaveBeenCalled();
  });
  it("inserts and audits a new market row", async () => {
    expect((await POST(request("POST", valid))).status).toBe(201);
    expect(state.inserted).toEqual([valid]);
    expect(state.audits[0]).toMatchObject({ agent_id: "ambush_market_presence_entry",
      args: { category_id: "beer", brand: "Modelo", market: "mia", intensity: 5 } });
  });
  it("updates intensity and note on a case-insensitive brand conflict", async () => {
    state.lookup = [{ id: "presence-1", brand: "Modelo" }];
    expect((await POST(request("POST", { ...valid, brand: "modelo", intensity: 4, note: "Updated" }))).status).toBe(200);
    expect(state.inserted).toHaveLength(0);
    expect(state.updated).toEqual([{ intensity: 4, note: "Updated" }]);
  });
  it("lists an optional category for any authenticated persona and rejects anonymous reads", async () => {
    personaMock.mockResolvedValue("dave"); state.rows = [{ id: "presence-1", ...valid }];
    const response = await GET(request("GET", undefined, "?category=beer"));
    await expect(response.json()).resolves.toEqual({ presence: state.rows });
    expect(state.filters).toContainEqual(["category_id", "beer"]);
    personaMock.mockResolvedValue(null);
    expect((await GET(request("GET"))).status).toBe(401);
  });
});
