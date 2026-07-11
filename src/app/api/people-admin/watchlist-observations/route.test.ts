import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getSessionPersonaMock, fromMock, insertMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  fromMock: vi.fn(),
  insertMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getSessionPersona: getSessionPersonaMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: vi.fn(() => ({ from: fromMock })) }));

const { POST } = await import("./route");

function request() {
  return new NextRequest("https://example.test/api/people-admin/watchlist-observations", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Alex Example",
      company: "Acme Sports",
      activity_note: "Announced a new sponsorship responsibility in a public post.",
      public_source_url: "https://example.com/public-post",
      activity_date: "2026-07-11",
    }),
  });
}

describe("curated watchlist observation endpoint", () => {
  afterEach(() => vi.unstubAllGlobals());
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
    getSessionPersonaMock.mockResolvedValue("steve");
    fromMock.mockImplementation((table: string) => {
      if (table === "accounts") {
        return { select: vi.fn().mockResolvedValue({ data: [{ id: "account-1", canonical_name: "Acme Sports" }], error: null }) };
      }
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }),
        }),
        insert: insertMock,
      };
    });
    insertMock.mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: "queue-1", review_status: "pending" }, error: null }),
      }),
    });
  });

  it("places a human observation into the existing People Admin queue without fetching the URL", async () => {
    const res = await POST(request());
    expect(res.status).toBe(201);
    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({
      candidate_full_name: "Alex Example",
      candidate_account_id: "account-1",
      review_status: "pending",
    }));
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({
      source_url_fetched: false,
      people_admin_queue: "/people-admin",
    });
  });

  it("rejects non-admin submissions", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");
    const res = await POST(request());
    expect(res.status).toBe(403);
    expect(fromMock).not.toHaveBeenCalled();
  });
});
