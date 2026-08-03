import { afterEach, describe, expect, it, vi } from "vitest";
import type { RawItem } from "@/types";
import { claude, classifyAnthropicFailure, scoreItem } from "./claude";

afterEach(() => vi.restoreAllMocks());

describe("classifyAnthropicFailure", () => {
  it("maps HTTP 401 to anthropic_auth", () => {
    expect(classifyAnthropicFailure({ status: 401 })).toBe("anthropic_auth");
  });

  it("maps an authentication error type to anthropic_auth", () => {
    expect(classifyAnthropicFailure({ type: "authentication_error" })).toBe("anthropic_auth");
  });

  it("maps HTTP 429 to anthropic_quota", () => {
    expect(classifyAnthropicFailure({ status: 429 })).toBe("anthropic_quota");
  });

  it("maps a billing or insufficient-credit error to anthropic_quota", () => {
    expect(classifyAnthropicFailure({
      error: { error: { type: "billing_error", message: "Credit balance is too low" } },
    })).toBe("anthropic_quota");
  });

  it("maps an unrelated error to unknown", () => {
    expect(classifyAnthropicFailure(new Error("connection closed"))).toBe("unknown");
  });

  it("classifies a rejected Claude request at the scoreItem call site", async () => {
    vi.spyOn(claude.messages, "create").mockRejectedValue({ status: 401 });
    const item: RawItem = {
      external_id: "failure-test",
      source: "test",
      source_category: "news",
      source_name: "Test",
      url: "https://example.test/failure-test",
      headline: "Failure classification",
      raw_summary: "Failure classification",
      published_at: "2026-08-02T12:00:00.000Z",
      tags: [],
    };

    await expect(scoreItem(item)).rejects.toMatchObject({
      failure_reason: "anthropic_auth",
    });
  });
});
