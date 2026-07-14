import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionPersonaMock, getAmbushCategoriesMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  getAmbushCategoriesMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));
vi.mock("@/lib/ambush-store", () => ({
  getAmbushCategories: getAmbushCategoriesMock,
}));

const { GET } = await import("./route");

describe("GET /api/ambush/signals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    getAmbushCategoriesMock.mockResolvedValue([
      { id: "payments", signals: [{ id: "signal-uuid" }] },
    ]);
  });

  it("rejects an unauthenticated request before reading the store", async () => {
    getSessionPersonaMock.mockResolvedValue(null);

    const response = await GET();

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(getAmbushCategoriesMock).not.toHaveBeenCalled();
  });

  it("returns categories to any signed-in persona", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      categories: [{ id: "payments", signals: [{ id: "signal-uuid" }] }],
    });
    expect(getAmbushCategoriesMock).toHaveBeenCalledOnce();
  });

  it("returns a safe server error when the store read fails", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    getAmbushCategoriesMock.mockRejectedValue(new Error("table unavailable"));

    const response = await GET();

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "table unavailable",
    });
    expect(warning).toHaveBeenCalledWith(
      "[ambush/signals] GET:",
      "table unavailable"
    );
    warning.mockRestore();
  });
});
