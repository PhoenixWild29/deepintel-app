import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const { captureMock, fromMock, state } = vi.hoisted(() => ({
  captureMock: vi.fn(),
  fromMock: vi.fn(),
  state: {
    signals: [] as Array<{ id: string; item: { url: string | null } }>,
    assets: [] as Array<{ signal_id: string }>,
    audits: [] as Array<Record<string, unknown>>,
  },
}));
vi.mock("@/lib/ambush-asset-capture", () => ({ captureSignalAssets: captureMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: vi.fn(() => ({ from: fromMock })) }));
const { POST } = await import("./route");
const originalSecret = process.env.CRON_SECRET;
function req(body: Record<string, unknown> = {}, auth = "Bearer correct-secret") {
  return new Request("https://example.test/api/admin/backfill/ambush-assets", {
    method: "POST",
    headers: { authorization: auth, "content-type": "application/json" },
    body: JSON.stringify(body),
  }) as never;
}
describe("POST /api/admin/backfill/ambush-assets", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "correct-secret";
    state.signals = [
      { id: "signal-1", item: { url: "https://news.test/one" } },
      { id: "signal-2", item: { url: "https://news.test/two" } },
      { id: "signal-3", item: { url: null } },
    ];
    state.assets = [{ signal_id: "signal-2" }];
    state.audits = [];
    captureMock.mockResolvedValue({ captured: 2, status: "ok" });
    fromMock.mockImplementation((table: string) => {
      if (table === "ambush_signals") return { select: () => ({ not: () => ({ order: async () => ({ data: state.signals, error: null }) }) }) };
      if (table === "ambush_signal_assets") return { select: async () => ({ data: state.assets, error: null }) };
      return { insert: async (row: Record<string, unknown>) => { state.audits.push(row); return { error: null }; } };
    });
  });
  afterEach(() => {
    if (originalSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalSecret;
  });
  it("rejects unauthorized requests", async () => {
    const response = await POST(req({}, "Bearer wrong"));
    expect(response.status).toBe(401);
    expect(fromMock).not.toHaveBeenCalled();
  });
  it("dry-runs only asset-free signals with item URLs and audits the queue", async () => {
    const response = await POST(req());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      dry_run: true, eligible: 1, processed: 0, captured: 0, errors: 0,
      details: [{ signal_id: "signal-1", url: "https://news.test/one", captured: 0, status: "dry_run" }],
    });
    expect(captureMock).not.toHaveBeenCalled();
    expect(state.audits[0]).toMatchObject({ agent_id: "ambush_asset_backfill" });
  });
  it("caps live external captures at the requested limit", async () => {
    state.assets = [];
    state.signals[2]!.item.url = "https://news.test/three";
    const response = await POST(req({ dry_run: false, limit: 1 }));
    await expect(response.json()).resolves.toMatchObject({
      dry_run: false, eligible: 3, processed: 1, captured: 2, errors: 0,
    });
    expect(captureMock).toHaveBeenCalledTimes(1);
    expect(captureMock).toHaveBeenCalledWith("signal-1", "https://news.test/one", expect.anything());
  });
});
