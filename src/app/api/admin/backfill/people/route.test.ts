import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { backfillPeopleBatchMock } = vi.hoisted(() => ({
  backfillPeopleBatchMock: vi.fn(),
}));

vi.mock("@/lib/people-backfill", () => ({
  backfillPeopleBatch: backfillPeopleBatchMock,
}));

const { POST } = await import("./route");

const ORIGINAL_SECRET = process.env.CRON_SECRET;

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = ORIGINAL_SECRET;
  }
});

function req(auth: string | null, body: Record<string, unknown> = {}) {
  const headers = new Headers({ "content-type": "application/json" });
  if (auth) headers.set("authorization", auth);
  return new Request("https://example.test/api/admin/backfill/people", {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }) as never;
}

describe("admin people backfill route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = "correct-secret";
    backfillPeopleBatchMock.mockResolvedValue({
      correlation_id: "batch-correlation",
      inner_resolver_correlation_id: "resolver-correlation",
      batch_size: 10,
      max_pages: 2,
      recent_days: 30,
      pages_scanned: 1,
      scan_exhausted: true,
      scanned: 1,
      queued: 1,
      skipped: 0,
      errors: 0,
      duration_ms: 5,
    });
  });

  it("fails closed without the cron secret", async () => {
    const res = await POST(req("Bearer wrong-secret"));

    expect(res.status).toBe(401);
    expect(backfillPeopleBatchMock).not.toHaveBeenCalled();
  });

  it("passes capped batch parameters through to the backfill", async () => {
    const res = await POST(
      req("Bearer correct-secret", { batch_size: 10, max_pages: 2, recent_days: 30 })
    );

    expect(res.status).toBe(200);
    expect(backfillPeopleBatchMock).toHaveBeenCalledWith({
      batchSize: 10,
      maxPages: 2,
      recentDays: 30,
    });
  });
});
