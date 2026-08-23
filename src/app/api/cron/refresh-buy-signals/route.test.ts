import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest, NextResponse } from "next/server";

const mocks = vi.hoisted(() => ({
  runBuySignals: vi.fn(),
  finalizeCronRun: vi.fn(),
  requireCronSecret: vi.fn(),
}));

vi.mock("@/lib/buy-signals", () => ({ runBuySignals: mocks.runBuySignals }));
vi.mock("@/lib/cron-runs", () => ({ finalizeCronRun: mocks.finalizeCronRun }));
vi.mock("@/lib/request-auth", () => ({ requireCronSecret: mocks.requireCronSecret }));

import { GET } from "@/app/api/cron/refresh-buy-signals/route";

function request() {
  return new NextRequest("https://example.test/api/cron/refresh-buy-signals");
}

describe("refresh-buy-signals cron route", () => {
  beforeEach(() => {
    mocks.requireCronSecret.mockReturnValue(null);
    mocks.finalizeCronRun.mockResolvedValue(undefined);
    mocks.runBuySignals.mockResolvedValue({
      signals: [],
      query_yields: { fixture: { fetched: 1, qualifying: 1 } },
      fetched: 1,
      detected: 1,
      selected: 1,
      inserted: 1,
      skipped_existing: 0,
      errors: 0,
      duration_ms: 1234,
      organization_resolution: {
        canonical: 1,
        unresolved_alias: 0,
        not_extracted: 0,
        model_invoked: 0,
        model_accepted: 0,
        model_rejected: 0,
        registry_errors: 0,
      },
    });
  });

  it("requires the shared cron secret", async () => {
    mocks.requireCronSecret.mockReturnValue(
      NextResponse.json({ error: "Unauthorized" }, { status: 401 }),
    );
    const response = await GET(request());
    expect(response.status).toBe(401);
    expect(mocks.runBuySignals).not.toHaveBeenCalled();
  });

  it("persists through only the independent buy-signals runner", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(mocks.runBuySignals).toHaveBeenCalledWith({ persist: true });
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      inserted: 1,
      duration_ms: 1234,
    });
    expect(mocks.finalizeCronRun).toHaveBeenCalledWith(
      "refresh-buy-signals",
      expect.objectContaining({ ok: true, errors: 0 }),
    );
  });
});
