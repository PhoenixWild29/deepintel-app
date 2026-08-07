import { beforeEach, describe, expect, it, vi } from "vitest";

const { insertMock } = vi.hoisted(() => ({ insertMock: vi.fn() }));

vi.mock("./supabase", () => ({
  getServiceClient: () => ({
    from: () => ({ insert: insertMock }),
  }),
}));

import { recordCronRun } from "./cron-runs";

describe("recordCronRun failure classification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    insertMock.mockResolvedValue({ error: null });
  });

  it("persists the classified failure reason on an errored run", async () => {
    await recordCronRun("refresh-sources", {
      ok: true,
      errors: 3,
      sample_error: "429 rate limit",
      failure_reason: "anthropic_quota",
      summary: { scored: 0 },
      startedAtMs: Date.now() - 100,
    });

    expect(insertMock).toHaveBeenCalledWith(expect.objectContaining({
      job: "refresh-sources",
      ok: true,
      errors: 3,
      failure_reason: "anthropic_quota",
    }));
  });
});
