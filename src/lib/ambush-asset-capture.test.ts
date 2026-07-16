import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase", () => ({ getServiceClient: vi.fn() }));
import { captureSignalAssets } from "./ambush-asset-capture";

function db() {
  const rows: Array<Record<string, unknown>> = [];
  const insert = vi.fn(async (row: Record<string, unknown>) => {
    rows.push(row);
    return { error: null };
  });
  return { rows, client: { from: vi.fn(() => ({ insert })) } };
}
afterEach(() => vi.unstubAllGlobals());
describe("captureSignalAssets", () => {
  it("extracts preview media and always stores the source page fallback", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      `<head><meta property="og:image" content="/hero.jpg"><meta name="twitter:image" content="https://cdn.test/hero.jpg"><meta property="og:video:url" content="https://cdn.test/spot.mp4"></head>`,
      { headers: { "content-type": "text/html" } }
    )));
    const supa = db();
    await expect(captureSignalAssets("signal-1", "https://press.test/story", supa.client as never))
      .resolves.toEqual({ captured: 3, status: "ok" });
    expect(supa.rows.map((row) => [row.kind, row.url])).toEqual([
      ["page", "https://press.test/story"],
      ["image", "https://press.test/hero.jpg"],
      ["video", "https://cdn.test/spot.mp4"],
    ]);
    expect(supa.rows.every((row) => row.verified === false)).toBe(true);
  });
  it("bails cleanly on non-HTML content", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("binary", {
      headers: { "content-type": "image/jpeg" },
    })));
    const supa = db();
    await expect(captureSignalAssets("signal-1", "https://press.test/file.jpg", supa.client as never))
      .resolves.toEqual({ captured: 0, status: "skipped" });
    expect(supa.rows).toEqual([]);
  });
  it("rejects bodies over 512KB without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("x", {
      headers: { "content-type": "text/html", "content-length": String(512 * 1024 + 1) },
    })));
    await expect(captureSignalAssets("signal-1", "https://press.test/large", db().client as never))
      .resolves.toEqual({ captured: 0, status: "error" });
  });
  it("rejects non-HTTP schemes before fetching", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(captureSignalAssets("signal-1", "file:///private/story", db().client as never))
      .resolves.toEqual({ captured: 0, status: "skipped" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("stores the page fallback when HTML has no preview metadata", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html><head></head></html>", {
      headers: { "content-type": "text/html; charset=utf-8" },
    })));
    const supa = db();
    await expect(captureSignalAssets("signal-1", "https://press.test/plain", supa.client as never))
      .resolves.toEqual({ captured: 1, status: "ok" });
    expect(supa.rows).toEqual([expect.objectContaining({ kind: "page", url: "https://press.test/plain" })]);
  });
});
