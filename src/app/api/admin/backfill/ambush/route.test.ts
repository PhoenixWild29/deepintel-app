import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  detectAmbushSignalsMock,
  fromMock,
  getSessionPersonaMock,
  limitMock,
  orderMock,
  selectMock,
  serviceClient,
} = vi.hoisted(() => {
  const limit = vi.fn();
  const order = vi.fn(() => ({ limit }));
  const select = vi.fn(() => ({ order }));
  const from = vi.fn(() => ({ select }));
  const client = { from };
  return {
    detectAmbushSignalsMock: vi.fn(),
    fromMock: from,
    getSessionPersonaMock: vi.fn(),
    limitMock: limit,
    orderMock: order,
    selectMock: select,
    serviceClient: client,
  };
});

vi.mock("@/lib/ambush-detector", () => ({
  detectAmbushSignals: detectAmbushSignalsMock,
}));
vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));
vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => serviceClient),
}));

const { POST } = await import("./route");

const stats = {
  scanned: 2,
  skipped_no_property: 0,
  candidates: 2,
  llm_invoked: 2,
  inserted: 1,
  not_ambush: 1,
  skipped_existing: 0,
  errors: 0,
  correlation_id: "ambush-correlation",
};

function request(body: Record<string, unknown> = {}) {
  return new Request("https://example.test/api/admin/backfill/ambush", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never;
}

describe("POST /api/admin/backfill/ambush", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    limitMock.mockResolvedValue({
      data: [{ id: "item-1" }, { id: "item-2" }],
      error: null,
    });
    detectAmbushSignalsMock.mockResolvedValue(stats);
  });

  it("returns 401 for an unauthenticated request", async () => {
    getSessionPersonaMock.mockResolvedValue(null);

    const response = await POST(request());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(fromMock).not.toHaveBeenCalled();
    expect(detectAmbushSignalsMock).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin persona", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");

    const response = await POST(request());

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "Forbidden" });
    expect(fromMock).not.toHaveBeenCalled();
    expect(detectAmbushSignalsMock).not.toHaveBeenCalled();
  });

  it("runs the detector over the latest 200 items by default", async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(stats);
    expect(fromMock).toHaveBeenCalledWith("items");
    expect(selectMock).toHaveBeenCalledWith("id");
    expect(orderMock).toHaveBeenCalledWith("published_at", {
      ascending: false,
      nullsFirst: false,
    });
    expect(limitMock).toHaveBeenCalledWith(200);
    expect(detectAmbushSignalsMock).toHaveBeenCalledWith(
      ["item-1", "item-2"],
      serviceClient
    );
  });

  it("caps an explicit item limit at 1000", async () => {
    const response = await POST(request({ limit: 5_000 }));

    expect(response.status).toBe(200);
    expect(limitMock).toHaveBeenCalledWith(1_000);
  });

  it("returns 500 when recent items cannot be loaded", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    limitMock.mockResolvedValue({
      data: null,
      error: new Error("items unavailable"),
    });

    const response = await POST(request());

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "items unavailable",
    });
    expect(detectAmbushSignalsMock).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(
      "[admin/backfill/ambush] POST:",
      "items unavailable"
    );
    warning.mockRestore();
  });
});
