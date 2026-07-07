import { afterEach, describe, expect, it } from "vitest";
import { requireCronSecret } from "@/lib/request-auth";

const ORIGINAL_SECRET = process.env.CRON_SECRET;

function request(auth?: string): Request {
  const headers = new Headers();
  if (auth) headers.set("authorization", auth);
  return new Request("https://example.com/api/admin/test", { headers });
}

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.CRON_SECRET;
  } else {
    process.env.CRON_SECRET = ORIGINAL_SECRET;
  }
});

describe("requireCronSecret", () => {
  it("returns 401 when CRON_SECRET is unset", () => {
    delete process.env.CRON_SECRET;

    const result = requireCronSecret(request("Bearer any"));

    expect(result?.status).toBe(401);
  });

  it("returns 401 when the bearer token is wrong", () => {
    process.env.CRON_SECRET = "correct-secret";

    const result = requireCronSecret(request("Bearer wrong-secret"));

    expect(result?.status).toBe(401);
  });

  it("passes when the bearer token matches", () => {
    process.env.CRON_SECRET = "correct-secret";

    const result = requireCronSecret(request("Bearer correct-secret"));

    expect(result).toBeNull();
  });
});
