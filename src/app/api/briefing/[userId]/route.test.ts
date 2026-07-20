import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Item } from "@/types";

const { personaMock, computeMock, contextMock, state } = vi.hoisted(() => ({
  personaMock: vi.fn(), computeMock: vi.fn(), contextMock: vi.fn(),
  state: { stored: null as Record<string, unknown> | null, storedItems: [] as Item[] },
}));
vi.mock("@/lib/auth", () => ({ getSessionPersona: personaMock }));
vi.mock("@/lib/briefing-compute", () => ({
  utcDateString: () => "2026-07-20", computeBriefingForPersona: computeMock,
}));
vi.mock("@/lib/sales-context", () => ({ getSalesContextBulk: contextMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: () => ({
  from: (table: string) => {
    if (table === "briefings") return { select: () => ({ eq: () => ({ eq: () => ({
      maybeSingle: async () => ({ data: state.stored }),
    }) }) }) };
    if (table === "profiles") return { select: () => ({ eq: () => ({ single: async () => ({
      data: { user_id: "steve", name: "Steve", role: "CEO" },
    }) }) }) };
    if (table === "items") return { select: () => ({ in: async () => ({ data: state.storedItems, error: null }) }) };
    throw new Error(`Unexpected table ${table}`);
  },
}) }));
const { GET } = await import("./route");

const scanItem = { id: "scan-1", external_id: "scan-1", source: "test", source_category: "news",
  source_name: "Test", url: "https://example.test/scan-1", headline: "Worth scanning",
  raw_summary: "Summary", ai_summary: "Summary", ai_actions: {}, severity: "low",
  persona_relevance: [], tags: [], published_at: "2026-07-20T12:00:00Z",
  fetched_at: "2026-07-20T12:00:00Z", reasoned_at: "2026-07-20T12:00:00Z" } as Item;

describe("briefing route worth_a_scan", () => {
  beforeEach(() => {
    vi.clearAllMocks(); personaMock.mockResolvedValue("steve"); state.stored = null; state.storedItems = [];
    computeMock.mockResolvedValue({ profile: { user_id: "steve", name: "Steve", role: "CEO" },
      computed: { top_three: [], sections: {}, ordered_items: [], worth_a_scan: [scanItem] } });
    contextMock.mockResolvedValue({ "scan-1": { item_id: "scan-1" } });
  });

  async function response() {
    return GET(new NextRequest("https://example.test/api/briefing/steve"),
      { params: Promise.resolve({ userId: "steve" }) });
  }

  it("attaches the fallback and its sales context on the live path", async () => {
    const body = await (await response()).json();
    expect(body).toMatchObject({ source: "live", total_items: 0, worth_a_scan: [{ id: "scan-1" }] });
    expect(body.sales_context).toEqual({ "scan-1": { item_id: "scan-1" } });
    expect(contextMock).toHaveBeenCalledWith(["scan-1"], expect.anything());
  });

  it("attaches the live fallback when stored item ids render empty", async () => {
    state.stored = { top_three_ids: ["stale"], section_ids: {}, morning_brief: "Quiet window",
      generated_at: "2026-07-20T10:00:00Z" };
    const body = await (await response()).json();
    expect(body).toMatchObject({ source: "stored", total_items: 0, worth_a_scan: [{ id: "scan-1" }] });
    expect(contextMock).toHaveBeenCalledWith(["scan-1"], expect.anything());
  });
});
