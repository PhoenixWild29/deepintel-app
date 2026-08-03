import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  fetchAllSources: vi.fn(),
  reasonAndStore: vi.fn(),
  finalizeCronRun: vi.fn(),
  requireCronSecret: vi.fn(),
  generateSalesIntelDigest: vi.fn(),
  deliverDigestEmail: vi.fn(),
}));

vi.mock("@/lib/sources", () => ({ fetchAllSources: mocks.fetchAllSources }));
vi.mock("@/lib/reasoner", () => ({ reasonAndStore: mocks.reasonAndStore }));
vi.mock("@/lib/cron-runs", () => ({ finalizeCronRun: mocks.finalizeCronRun }));
vi.mock("@/lib/request-auth", () => ({ requireCronSecret: mocks.requireCronSecret }));
vi.mock("@/lib/sales-intel-digest", () => ({ generateSalesIntelDigest: mocks.generateSalesIntelDigest }));
vi.mock("@/lib/digest-email", () => ({ deliverDigestEmail: mocks.deliverDigestEmail }));

import { GET } from "@/app/api/cron/refresh-sources/route";

const generated = {
  id: "digest-1",
  digestDate: "2026-07-16",
  fileName: "sales-intel-digest-2026-07-16.md",
  markdown: "# Digest\n",
  sectionCounts: { top_items: 1 },
  reused: false,
};

async function runCron() {
  const response = await GET(new NextRequest("https://example.test/api/cron/refresh-sources"));
  const events = (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  return events.at(-1) as Record<string, unknown>;
}

describe("refresh-sources digest delivery boundary", () => {
  beforeEach(() => {
    mocks.requireCronSecret.mockReturnValue(null);
    mocks.fetchAllSources.mockResolvedValue({ items: [], source_counts: {} });
    mocks.reasonAndStore.mockResolvedValue({ inserted: 0, skipped: 0, errors: 0 });
    mocks.finalizeCronRun.mockResolvedValue(undefined);
    mocks.generateSalesIntelDigest.mockResolvedValue(generated);
    mocks.deliverDigestEmail.mockResolvedValue({ status: "delivered", deliveredAt: "2026-07-16T09:00:00.000Z" });
  });

  it("skips delivery for a reused scheduled digest", async () => {
    mocks.generateSalesIntelDigest.mockResolvedValue({ ...generated, reused: true });

    const complete = await runCron();

    expect(complete.ok).toBe(true);
    expect(mocks.deliverDigestEmail).not.toHaveBeenCalled();
    expect(complete.digest).toMatchObject({
      status: "already_generated",
      delivery: { status: "not_attempted_existing_digest" },
    });
  });

  it("completes ok when delivery reports a failure", async () => {
    mocks.deliverDigestEmail.mockResolvedValue({ status: "failed", error: "resend_delivery_failed_status_503" });

    const complete = await runCron();

    expect(complete.ok).toBe(true);
    expect(complete.digest).toMatchObject({
      status: "generated",
      delivery: { status: "failed", error: "resend_delivery_failed_status_503" },
    });
  });

  it("contains an unexpected delivery exception after digest persistence", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    mocks.deliverDigestEmail.mockRejectedValue(new Error("provider details must not escape"));

    const complete = await runCron();

    expect(complete.ok).toBe(true);
    expect(complete.digest).toMatchObject({
      status: "generated",
      id: "digest-1",
      delivery: { status: "failed", error: "unexpected_delivery_error" },
    });
    expect(warn).toHaveBeenCalledWith("[cron] digest delivery threw unexpectedly");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("provider details must not escape");
  });

  it("records and returns the dominant Anthropic failure reason", async () => {
    mocks.reasonAndStore.mockResolvedValue({
      inserted: 0,
      scored: 0,
      skipped_existing: 0,
      errors: 55,
      sample_error: "429 rate limit",
      failure_reason: "anthropic_quota",
    });

    const complete = await runCron();

    expect(complete.failure_reason).toBe("anthropic_quota");
    expect(mocks.finalizeCronRun).toHaveBeenCalledWith(
      "refresh-sources",
      expect.objectContaining({
        errors: 55,
        failure_reason: "anthropic_quota",
      })
    );
  });
});
