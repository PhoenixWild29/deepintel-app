import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { personaMock, fromMock, state } = vi.hoisted(() => ({
  personaMock: vi.fn(), fromMock: vi.fn(), state: {
    rows: [] as Record<string, unknown>[], inserted: [] as Record<string, unknown>[],
    audits: [] as Record<string, unknown>[], filters: [] as Array<[string, unknown]>,
    orders: [] as Array<[string, unknown]>, limit: 0,
  },
}));
vi.mock("@/lib/auth", () => ({ getSessionPersona: personaMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => ({ from: fromMock }) }));
const { GET, POST } = await import("./route");

const valid = { category_id: "beer", headline: "Budweiser activation", assets: "Rights",
  landing: "Needs more voice", quality: "at_risk", integration_score: 30,
  placement_count: 4, reading_date: "2026-07-10", note: "Seed" };
function request(method: "GET" | "POST", body?: Record<string, unknown>, query = "") {
  return new NextRequest(`https://example.test/api/admin/ambush/activation-readings${query}`, {
    method, ...(body && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
}

describe("ambush activation readings route", () => {
  beforeEach(() => {
    vi.clearAllMocks(); personaMock.mockResolvedValue("steve");
    Object.assign(state, { rows: [], inserted: [], audits: [], filters: [], orders: [], limit: 0 });
    fromMock.mockImplementation((table: string) => {
      if (table === "audit_log") return { insert: async (row: Record<string, unknown>) => {
        state.audits.push(row); return { error: null };
      } };
      const query = {
        order(field: string, options: unknown) { state.orders.push([field, options]); return this; },
        limit(count: number) { state.limit = count; return this; },
        eq(field: string, value: unknown) { state.filters.push([field, value]); return this; },
        then(resolve: (value: unknown) => void) { resolve({ data: state.rows, error: null }); },
      };
      return { select: () => query, insert: (row: Record<string, unknown>) => {
        state.inserted.push(row); return { select: () => ({ single: async () =>
          ({ data: { id: "reading-1", ...row }, error: null }) }) };
      } };
    });
  });

  it.each([[null, 401], ["dave", 403]] as const)("rejects POST for persona %s", async (persona, status) => {
    personaMock.mockResolvedValue(persona);
    expect((await POST(request("POST", valid))).status).toBe(status);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it.each([
    [{ ...valid, quality: "unknown" }, "quality"],
    [{ ...valid, integration_score: -1 }, "integration_score"],
    [{ ...valid, integration_score: 101 }, "integration_score"],
    [{ ...valid, placement_count: -1 }, "placement_count"],
    [{ ...valid, placement_count: 1.5 }, "placement_count"],
    [{ ...valid, reading_date: "2026-02-30" }, "reading_date"],
    [{ ...valid, surprise: true }, "surprise"],
  ])("rejects invalid input naming %s", async (body, field) => {
    const response = await POST(request("POST", body));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain(field);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("creates and audits a validated reading", async () => {
    expect((await POST(request("POST", valid))).status).toBe(201);
    expect(state.inserted).toEqual([{ ...valid, created_by: "steve" }]);
    expect(state.audits[0]).toMatchObject({ agent_id: "activation_reading_entry",
      args: { category_id: "beer", quality: "at_risk", integration_score: 30 } });
  });

  it("lists a filtered newest-first page for any authenticated persona", async () => {
    personaMock.mockResolvedValue(null);
    expect((await GET(request("GET"))).status).toBe(401);
    personaMock.mockResolvedValue("dave"); state.rows = [{ id: "new" }, { id: "old" }];
    const response = await GET(request("GET", undefined, "?category=beer"));
    await expect(response.json()).resolves.toEqual({ readings: state.rows });
    expect(state.filters).toEqual([["category_id", "beer"]]);
    expect(state.orders).toEqual([["reading_date", { ascending: false }], ["created_at", { ascending: false }]]);
    expect(state.limit).toBe(100);
  });
});
