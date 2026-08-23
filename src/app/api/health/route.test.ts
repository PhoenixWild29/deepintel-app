import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { getCronHealthMock } = vi.hoisted(() => ({ getCronHealthMock: vi.fn() }));

vi.mock("@/lib/cron-runs", () => ({ getCronHealth: getCronHealthMock }));

import { GET } from "./route";

const baseJob = {
  job: "refresh-sources" as const,
  last_run_at: "2026-08-02T12:00:00.000Z",
  last_success_at: "2026-08-01T12:00:00.000Z",
  minutes_since_success: 1440,
  last_ok: true,
  errors: 55,
  sample_error: "provider request failed",
  summary: {},
};

describe("GET /api/health failure_reason", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllEnvs());

  it("includes human-readable failure_reason for an unhealthy job", async () => {
    getCronHealthMock.mockResolvedValue({ jobs: [{
      ...baseJob,
      status: "unhealthy",
      failure_reason: "anthropic_quota",
    }] });

    const response = await GET(new NextRequest("https://example.test/api/health"));
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.jobs[0].failure_reason).toBe(
      "Anthropic API quota exhausted or credits depleted, check the Anthropic console"
    );
    expect(body.jobs[0]).toMatchObject({
      status: "unhealthy",
      minutes_since_success: 1440,
    });
  });

  it("omits failure_reason when the job is healthy", async () => {
    getCronHealthMock.mockResolvedValue({ jobs: [{
      ...baseJob,
      status: "healthy",
      minutes_since_success: 5,
      errors: 0,
      failure_reason: "anthropic_quota",
    }] });

    const response = await GET(new NextRequest("https://example.test/api/health"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.jobs[0]).not.toHaveProperty("failure_reason");
  });

  it("describes an Anthropic authentication failure without provider details", async () => {
    getCronHealthMock.mockResolvedValue({ jobs: [{
      ...baseJob,
      status: "unhealthy",
      failure_reason: "anthropic_auth",
    }] });

    const response = await GET(new NextRequest("https://example.test/api/health"));
    const body = await response.json();

    expect(body.jobs[0].failure_reason).toBe(
      "Anthropic API authentication failed, check the Anthropic API key and Anthropic console"
    );
  });

  it("exposes the default-off Google News RSS state without changing job health", async () => {
    vi.stubEnv("GOOGLE_NEWS_RSS_ENABLED", "0");
    getCronHealthMock.mockResolvedValue({ jobs: [{
      ...baseJob,
      status: "healthy",
      minutes_since_success: 5,
      errors: 0,
    }] });

    const response = await GET(new NextRequest("https://example.test/api/health"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.sources.google_news_rss).toMatchObject({
      enabled: false,
      status: "disabled",
      env_var: "GOOGLE_NEWS_RSS_ENABLED",
    });
    expect(body.sources.google_news_rss.affected_lanes).toContain("buy_signals_news");
  });
});
