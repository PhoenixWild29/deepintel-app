import { beforeEach, describe, expect, it, vi } from "vitest";
const { fromMock, personaMock, state } = vi.hoisted(() => ({
  fromMock: vi.fn(), personaMock: vi.fn(),
  state: {
    signalExists: true, insertError: null as { code: string; message: string } | null,
    existing: null as Record<string, unknown> | null, deleteCount: 1,
    inserts: [] as Array<Record<string, unknown>>, audits: [] as Array<Record<string, unknown>>,
    deletes: [] as Array<[string, unknown]>,
  },
}));
vi.mock("@/lib/auth", () => ({ getSessionPersona: personaMock }));
vi.mock("@/lib/supabase", () => ({ getServiceClient: vi.fn(() => ({ from: fromMock })) }));
const { DELETE, POST } = await import("./route");
const id = "11111111-1111-4111-8111-111111111111";
const params = { params: Promise.resolve({ id }) };
const asset = { kind: "image", url: "https://cdn.test/creative.jpg", caption: "Creative", source_channel: "library" };
function req(method: "POST" | "DELETE", body: Record<string, unknown>) {
  return new Request(`https://example.test/api/admin/ambush/signals/${id}/assets`, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }) as never;
}
describe("admin ambush signal assets route", () => {
  beforeEach(() => {
    vi.clearAllMocks(); personaMock.mockResolvedValue("steve");
    Object.assign(state, { signalExists: true, insertError: null, existing: null, deleteCount: 1 });
    state.inserts = []; state.audits = []; state.deletes = [];
    fromMock.mockImplementation((table: string) => {
      const query = {
        eq: (key: string, value: unknown) => { state.deletes.push([key, value]); return query; },
        maybeSingle: async () => ({ data: table === "ambush_signals" ? (state.signalExists ? { id } : null) : state.existing, error: null }),
      };
      if (table === "ambush_signals") return { select: () => query };
      if (table === "ambush_signal_assets") return {
        insert: async (row: Record<string, unknown>) => { state.inserts.push(row); return { error: state.insertError }; },
        select: () => query,
        delete: () => ({
          eq: (key: string, value: unknown) => {
            state.deletes.push([key, value]);
            return { eq: async (nextKey: string, nextValue: unknown) => {
              state.deletes.push([nextKey, nextValue]); return { count: state.deleteCount, error: null };
            } };
          },
        }),
      };
      return { insert: async (row: Record<string, unknown>) => { state.audits.push(row); return { error: null }; } };
    });
  });
  it.each([[null, 401], ["dave", 403]] as const)("rejects non-admin persona %s", async (persona, status) => {
    personaMock.mockResolvedValue(persona);
    expect((await POST(req("POST", asset), params)).status).toBe(status);
    expect(fromMock).not.toHaveBeenCalled();
  });
  it.each([
    [{ ...asset, kind: "audio" }, "kind"],
    [{ ...asset, url: "file:///tmp/creative.jpg" }, "url"],
    [{ ...asset, caption: "x".repeat(501) }, "caption"],
  ])("rejects invalid curated input", async (body, message) => {
    const response = await POST(req("POST", body), params);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain(message);
    expect(fromMock).not.toHaveBeenCalled();
  });
  it("returns 404 for an unknown signal", async () => {
    state.signalExists = false;
    const response = await POST(req("POST", asset), params);
    expect(response.status).toBe(404);
    expect(state.inserts).toHaveLength(0);
  });
  it("attaches an unverified asset and audits the action", async () => {
    const response = await POST(req("POST", asset), params);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ ok: true, asset: { ...asset, verified: false, captured_at: expect.any(String) } });
    expect(state.inserts[0]).toMatchObject({ signal_id: id, ...asset, verified: false });
    expect(state.audits[0]).toMatchObject({ agent_id: "ambush_asset_curation", args: { signal_id: id, action: "attach", url: asset.url } });
  });
  it("treats a duplicate attachment as an idempotent success", async () => {
    state.insertError = { code: "23505", message: "duplicate" };
    state.existing = { ...asset, verified: true, captured_at: "2026-07-16T12:00:00.000Z" };
    const response = await POST(req("POST", asset), params);
    await expect(response.json()).resolves.toMatchObject({ ok: true, duplicate: true, asset: state.existing });
  });
  it("deletes by signal and URL and audit-logs the action", async () => {
    const response = await DELETE(req("DELETE", { url: asset.url }), params);
    await expect(response.json()).resolves.toEqual({ ok: true, deleted: 1 });
    expect(state.deletes.slice(-2)).toEqual([["signal_id", id], ["url", asset.url]]);
    expect(state.audits[0]).toMatchObject({ agent_id: "ambush_asset_curation", args: { signal_id: id, action: "delete", url: asset.url } });
  });
});
