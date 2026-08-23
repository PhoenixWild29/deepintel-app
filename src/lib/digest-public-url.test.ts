import { describe, expect, it } from "vitest";
import { canonicalDigestPublicUrl, digestPublicUrlSuffix } from "@/lib/digest-public-url";

function expectRejected(value: string) {
  expect(canonicalDigestPublicUrl(value)).toBe("");
  expect(digestPublicUrlSuffix(value)).toBe("");
}

function expectSafeSuffix(value: string, expectedUrl: string) {
  const suffix = digestPublicUrlSuffix(value);
  expect(canonicalDigestPublicUrl(value)).toBe(expectedUrl);
  expect(suffix).toBe(`; URL: ${expectedUrl}`);
  expect(suffix).not.toMatch(/[\u0000-\u001F\u007F]/);
}

describe("digest public URL rendering", () => {
  it("rejects non-http public URL schemes", () => {
    expectRejected("javascript:alert(1)");
    expectRejected("data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==");
  });

  it("rejects URLs containing control characters", () => {
    expectRejected("https://example.com/story\rX-Injected: yes");
    expectRejected("https://example.com/story\nX-Injected: yes");
    expectRejected("https://example.com/sto\try");
  });

  it("renders angle brackets only through URL.href normalization", () => {
    expectSafeSuffix(
      "https://example.com/<tag>?q=<x>",
      "https://example.com/%3Ctag%3E?q=%3Cx%3E",
    );
  });

  it("normalizes leading and trailing whitespace through URL.href", () => {
    expectSafeSuffix(
      "  https://Example.com/path  ",
      "https://example.com/path",
    );
  });
});
