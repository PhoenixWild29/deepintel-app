import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { ingestMock } = vi.hoisted(() => ({ ingestMock: vi.fn() }));

vi.mock("@/lib/digideck-parser", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/digideck-parser")>();
  return { ...original, ingestDigideckAlert: ingestMock };
});

const { POST } = await import("./route");

function request(body: string, authorized = true) {
  return new NextRequest("https://example.test/api/admin/digideck/parse", {
    method: "POST",
    body,
    headers: {
      "content-type": "text/plain",
      ...(authorized ? { authorization: "Bearer test-cron-secret" } : {}),
    },
  });
}

describe("DigiDeck parser endpoint", () => {
  beforeEach(() => {
    process.env.CRON_SECRET = "test-cron-secret";
    ingestMock.mockReset();
    ingestMock.mockResolvedValue({ signal: { source_category: "digideck" }, account_id: "account-1", inserted: true });
  });

  afterEach(() => delete process.env.CRON_SECRET);

  it("fails closed without its bearer secret", async () => {
    const res = await POST(request("alert", false));
    expect(res.status).toBe(401);
    expect(ingestMock).not.toHaveBeenCalled();
  });

  it("passes text directly to the parser and returns the account association", async () => {
    const res = await POST(request("synthetic forwarded alert"));
    expect(res.status).toBe(201);
    expect(ingestMock).toHaveBeenCalledWith("synthetic forwarded alert");
    expect(await res.json()).toMatchObject({ account_id: "account-1", inserted: true });
  });
});
