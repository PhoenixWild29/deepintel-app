import { beforeEach, describe, expect, it, vi } from "vitest";

const insertMock = vi.fn();

vi.mock("@/lib/auth", () => ({
  getSessionPersona: vi.fn(async () => "steve"),
}));

vi.mock("@/lib/supabase", () => ({
  getServiceClient: vi.fn(() => ({
    from: vi.fn(() => ({
      insert: insertMock,
    })),
  })),
}));

const { POST } = await import("./route");

describe("feedback UUID validation", () => {
  beforeEach(() => {
    insertMock.mockResolvedValue({ error: null });
  });

  it("accepts canonical UUIDs", async () => {
    const res = await POST(
      new Request("https://example.test/api/feedback", {
        method: "POST",
        body: JSON.stringify({ item_id: crypto.randomUUID(), action: "save" }),
      }) as never
    );

    expect(res.status).toBe(200);
  });

  it("rejects malformed UUIDs", async () => {
    const res = await POST(
      new Request("https://example.test/api/feedback", {
        method: "POST",
        body: JSON.stringify({ item_id: "not-a-uuid", action: "save" }),
      }) as never
    );

    expect(res.status).toBe(400);
    await expect(res.json()).resolves.toEqual({ error: "item_id must be a UUID" });
  });
});
