import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionPersonaMock, reviewAmbushSignalMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  reviewAmbushSignalMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));
vi.mock("@/lib/ambush-store", () => ({
  reviewAmbushSignal: reviewAmbushSignalMock,
}));

const { POST } = await import("./route");

const signalId = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({ id: signalId }) };

function request(body: Record<string, unknown>) {
  return new Request(`https://example.test/api/ambush/signals/${signalId}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never;
}

describe("POST /api/ambush/signals/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    reviewAmbushSignalMock.mockResolvedValue(true);
  });

  it("returns 401 for an unauthenticated request", async () => {
    getSessionPersonaMock.mockResolvedValue(null);

    const response = await POST(request({ action: "confirm" }), params);

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "Unauthorized" });
    expect(reviewAmbushSignalMock).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin persona", async () => {
    getSessionPersonaMock.mockResolvedValue("dave");

    const response = await POST(request({ action: "confirm" }), params);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "Forbidden" });
    expect(reviewAmbushSignalMock).not.toHaveBeenCalled();
  });

  it("rejects a malformed signal UUID", async () => {
    const response = await POST(request({ action: "confirm" }), {
      params: Promise.resolve({ id: "pay-paypal" }),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "id must be a UUID",
    });
    expect(reviewAmbushSignalMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported actions", async () => {
    const response = await POST(request({ action: "approve" }), params);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "action must be 'confirm' or 'dismiss'",
    });
    expect(reviewAmbushSignalMock).not.toHaveBeenCalled();
  });

  it("returns 409 when the signal is no longer pending", async () => {
    reviewAmbushSignalMock.mockResolvedValue(false);

    const response = await POST(request({ action: "dismiss" }), params);

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: "signal is not pending; nothing to review",
    });
    expect(reviewAmbushSignalMock).toHaveBeenCalledWith(
      signalId,
      "dismiss",
      "steve"
    );
  });

  it.each([
    ["confirm", "confirmed"],
    ["dismiss", "dismissed"],
  ] as const)("returns 200 and the new state for %s", async (action, state) => {
    const response = await POST(request({ action }), params);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ok: true,
      review_state: state,
    });
    expect(reviewAmbushSignalMock).toHaveBeenCalledWith(
      signalId,
      action,
      "steve"
    );
  });

  it("returns 500 when the review RPC fails", async () => {
    const warning = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    reviewAmbushSignalMock.mockRejectedValue(new Error("review unavailable"));

    const response = await POST(request({ action: "confirm" }), params);

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "review unavailable",
    });
    expect(warning).toHaveBeenCalledWith(
      "[ambush/signals/id] POST:",
      "review unavailable"
    );
    warning.mockRestore();
  });
});
