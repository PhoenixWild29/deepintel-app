import { describe, expect, it } from "vitest";
import { buildSourceUserAgent, DEFAULT_SOURCE_CONTACT_EMAIL, SOURCE_TIMEOUT_MS } from "./sports-source-utils";

describe("shared source HTTP policy", () => {
  it("builds an honest UA with a configurable contact address", () => {
    expect(buildSourceUserAgent("sources@sportsbiz.com")).toBe(
      "DeepIntel/0.1 (SportsBiz research; sources@sportsbiz.com)"
    );
  });

  it("keeps the existing contact as the default and rejects header injection", () => {
    expect(buildSourceUserAgent()).toContain(DEFAULT_SOURCE_CONTACT_EMAIL);
    expect(buildSourceUserAgent("bad@example.com\r\nX-Test: injected")).toContain(DEFAULT_SOURCE_CONTACT_EMAIL);
  });

  it("retains the shared bounded request timeout", () => {
    expect(SOURCE_TIMEOUT_MS).toBe(10_000);
  });
});
