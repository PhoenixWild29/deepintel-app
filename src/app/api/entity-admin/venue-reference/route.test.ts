import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getSessionPersonaMock, fromMock, upsertMock, updateMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  fromMock: vi.fn(),
  upsertMock: vi.fn(),
  updateMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ getSessionPersona: getSessionPersonaMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: vi.fn(() => ({ from: fromMock })) }));

const { POST, PATCH } = await import("./route");

function request(body: Record<string, unknown>, method = "POST") {
  return new NextRequest("https://example.test/api/entity-admin/venue-reference", {
    method,
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  });
}

describe("venue reference admin route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    const propertyBuilder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: { id: "property-1", canonical_name: "Wells Fargo Championship" }, error: null }),
    };
    const venueBuilder = {
      upsert: upsertMock,
      update: updateMock,
    };
    upsertMock.mockReturnValue({
      select: vi.fn().mockReturnValue({ single: vi.fn().mockResolvedValue({ data: { id: "venue-1", review_status: "pending", active: false }, error: null }) }),
    });
    updateMock.mockReturnValue({
      eq: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({ maybeSingle: vi.fn().mockResolvedValue({ data: { id: "venue-1", review_status: "confirmed", active: true }, error: null }) }),
      }),
    });
    fromMock.mockImplementation((table: string) => table === "properties" ? propertyBuilder : venueBuilder);
  });

  it("creates edits as inactive pending rows", async () => {
    const res = await POST(request({
      property_id: "property-1",
      source_label: "SportsBiz delivery register",
      source_date: "2026-07-11",
    }));
    expect(res.status).toBe(201);
    expect(upsertMock).toHaveBeenCalledWith(expect.objectContaining({
      property_id: "property-1",
      active: false,
      review_status: "pending",
    }), { onConflict: "property_id" });
  });

  it("requires a separate admin confirmation before activation", async () => {
    const req = request({ id: "venue-1", action: "confirm" }, "PATCH");
    const res = await PATCH(req);
    expect(res.status).toBe(200);
    expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({
      active: true,
      review_status: "confirmed",
      reviewed_by_persona_id: "steve",
    }));
  });

  it("rejects non-admin edits", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");
    const res = await POST(request({}));
    expect(res.status).toBe(403);
    expect(fromMock).not.toHaveBeenCalled();
  });
});
