import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getSessionPersonaMock, getAmbushLandscapeMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  getAmbushLandscapeMock: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getSessionPersona: getSessionPersonaMock }));
vi.mock("@/lib/ambush-landscape", () => ({ getAmbushLandscape: getAmbushLandscapeMock }));

const { GET } = await import("./route");
const request = (query = "") => new NextRequest(`http://localhost/api/ambush/landscape${query}`);

describe("GET /api/ambush/landscape", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    getAmbushLandscapeMock.mockResolvedValue([{ category: { id: "beer" } }]);
  });

  it("returns 401 before reading the landscape when unauthenticated", async () => {
    getSessionPersonaMock.mockResolvedValue(null);
    const response = await GET(request("?category=beer"));
    expect(response.status).toBe(401);
    expect(getAmbushLandscapeMock).not.toHaveBeenCalled();
  });

  it("passes the category filter for any signed-in persona", async () => {
    const response = await GET(request("?category=beer"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ categories: [{ category: { id: "beer" } }] });
    expect(getAmbushLandscapeMock).toHaveBeenCalledWith("beer");
  });

  it("returns a safe 500 when assembly fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    getAmbushLandscapeMock.mockRejectedValue(new Error("database unavailable"));
    const response = await GET(request());
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: "database unavailable" });
  });
});
