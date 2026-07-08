import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getSessionPersonaMock, getWarmPathsForAccountMock } = vi.hoisted(() => ({
  getSessionPersonaMock: vi.fn(),
  getWarmPathsForAccountMock: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  getSessionPersona: getSessionPersonaMock,
}));

vi.mock("@/lib/warm-paths", () => ({
  getWarmPathsForAccount: getWarmPathsForAccountMock,
}));

const { GET } = await import("./route");

const uuid = "11111111-1111-4111-8111-111111111111";

function req(query = "") {
  return new NextRequest(`https://example.test/api/revenue-engine/warm-paths${query}`);
}

describe("revenue-engine warm-paths route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSessionPersonaMock.mockResolvedValue("steve");
    getWarmPathsForAccountMock.mockResolvedValue({
      account_id: uuid,
      brand_ids: [],
      paths: [],
      pending_candidate_count: 0,
    });
  });

  it("requires a session", async () => {
    getSessionPersonaMock.mockResolvedValue(null);

    const res = await GET(req(`?account_id=${uuid}`));

    expect(res.status).toBe(401);
    expect(getWarmPathsForAccountMock).not.toHaveBeenCalled();
  });

  it("validates account_id as a UUID", async () => {
    const res = await GET(req("?account_id=not-a-uuid"));

    expect(res.status).toBe(400);
    expect(getWarmPathsForAccountMock).not.toHaveBeenCalled();
  });

  it("blocks pending candidates for non-reviewer personas", async () => {
    getSessionPersonaMock.mockResolvedValue("sam");

    const res = await GET(req(`?account_id=${uuid}&include_pending=1`));

    expect(res.status).toBe(403);
    expect(getWarmPathsForAccountMock).not.toHaveBeenCalled();
  });

  it("passes includePending only for admin/reviewer requests", async () => {
    const res = await GET(req(`?account_id=${uuid}&include_pending=1`));

    expect(res.status).toBe(200);
    expect(getWarmPathsForAccountMock).toHaveBeenCalledWith(uuid, {
      includePending: true,
      countPending: true,
    });
    await expect(res.json()).resolves.toMatchObject({
      can_include_pending: true,
      include_pending: true,
    });
  });
});
