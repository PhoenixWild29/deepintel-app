import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { personaMock, fromMock, state } = vi.hoisted(() => ({
  personaMock: vi.fn(),
  fromMock: vi.fn(),
  state: {
    readings: [] as Record<string, unknown>[],
    inserted: [] as Record<string, unknown>[],
    audits: [] as Record<string, unknown>[],
    filters: [] as Array<[string, unknown]>,
    orders: [] as Array<[string, unknown]>,
    limit: 0,
    insertError: null as { code: string; message: string } | null,
  },
}));

vi.mock("@/lib/auth", () => ({ getSessionPersona: personaMock }));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => ({ from: fromMock })),
}));

const { GET, POST } = await import("./route");
const valid = {
  category_id: "beer", territory: "US", pct_correct: 61,
  sample_size: 400, method: "survey", reading_date: "2026-07-10", notes: "Wave one",
};

function request(method: "GET" | "POST", body?: Record<string, unknown>, query = "") {
  return new NextRequest(`https://example.test/api/admin/ambush/mindshare-readings${query}`, {
    method,
    ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
}

describe("ambush mindshare readings route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    personaMock.mockResolvedValue("steve");
    Object.assign(state, { readings: [], inserted: [], audits: [], filters: [], orders: [], limit: 0, insertError: null });
    fromMock.mockImplementation((table: string) => {
      if (table === "audit_log") return {
        insert: async (row: Record<string, unknown>) => {
          state.audits.push(row);
          return { error: null };
        },
      };
      const query = {
        order: (field: string, options: unknown) => {
          state.orders.push([field, options]);
          return query;
        },
        limit: (count: number) => {
          state.limit = count;
          return query;
        },
        eq: (field: string, value: unknown) => {
          state.filters.push([field, value]);
          return query;
        },
        then: (resolve: (value: unknown) => void) => resolve({ data: state.readings, error: null }),
      };
      return {
        select: () => query,
        insert: (row: Record<string, unknown>) => {
          state.inserted.push(row);
          return {
            select: () => ({
              single: async () => ({ data: { id: "reading-1", ...row }, error: state.insertError }),
            }),
          };
        },
      };
    });
  });

  it.each([[null, 401], ["dave", 403]] as const)(
    "rejects POST for persona %s", async (persona, status) => {
      personaMock.mockResolvedValue(persona);
      expect((await POST(request("POST", valid))).status).toBe(status);
      expect(fromMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    [{ ...valid, pct_correct: -1 }, "pct_correct"],
    [{ ...valid, pct_correct: 101 }, "pct_correct"],
    [{ ...valid, sample_size: 0 }, "sample_size"],
    [{ ...valid, sample_size: 1.5 }, "sample_size"],
    [{ ...valid, method: "panel" }, "method"],
    [{ ...valid, reading_date: "2026-02-30" }, "reading_date"],
    [{ ...valid, surprise: true }, "surprise"],
  ])("rejects invalid input naming field %s", async (body, field) => {
    const response = await POST(request("POST", body));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain(field);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("creates and audits a validated reading", async () => {
    const response = await POST(request("POST", valid));
    expect(response.status).toBe(201);
    expect(state.inserted[0]).toEqual({ ...valid, created_by: "steve" });
    expect(state.audits[0]).toMatchObject({
      agent_id: "mindshare_reading_entry",
      args: { category_id: "beer", pct_correct: 61, reading_date: "2026-07-10" },
    });
  });

  it("names category_id when the category does not exist", async () => {
    state.insertError = { code: "23503", message: "foreign key violation" };
    const response = await POST(request("POST", valid));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain("category_id");
    expect(state.audits).toHaveLength(0);
  });

  it("allows any authenticated persona to list a filtered newest-first page", async () => {
    personaMock.mockResolvedValue("dave");
    state.readings = [{ id: "new" }, { id: "old" }];
    const response = await GET(request("GET", undefined, "?category=beer"));
    await expect(response.json()).resolves.toEqual({ readings: state.readings });
    expect(state.filters).toEqual([["category_id", "beer"]]);
    expect(state.orders).toEqual([
      ["reading_date", { ascending: false }],
      ["created_at", { ascending: false }],
    ]);
    expect(state.limit).toBe(100);
  });
});
