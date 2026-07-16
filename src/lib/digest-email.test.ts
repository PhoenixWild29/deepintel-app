import { describe, expect, it, vi } from "vitest";
import { deliverDigestEmail, type ResendClient, type ResendMessage } from "@/lib/digest-email";

const digest = {
  id: "digest-1",
  digestDate: "2026-07-16",
  markdown: "# Digest\n\nSignal <review required>\n",
};

function dependencies(statuses: number[] = [200]) {
  const messages: ResendMessage[] = [];
  const send = vi.fn(async (message: ResendMessage) => {
    messages.push(message);
    const status = statuses.shift() ?? 200;
    return { ok: status >= 200 && status < 300, status };
  });
  const recordDelivered = vi.fn(async () => undefined);
  const recordError = vi.fn(async () => undefined);
  return {
    client: { send } satisfies ResendClient,
    store: { recordDelivered, recordError },
    messages,
  };
}

const enabledEnv = {
  DIGEST_EMAIL_ENABLED: "true",
  DIGEST_EMAIL_TO: "pm-agent-sshamber@sportsbiz.com",
  DIGEST_EMAIL_FROM: "DeepIntel <digest@sportsbiz.com>",
  RESEND_API_KEY: "test-secret-never-log",
};

describe("deliverDigestEmail", () => {
  it("sends nothing when the gate is off", async () => {
    const deps = dependencies();
    const result = await deliverDigestEmail(digest, {
      ...deps,
      env: { ...enabledEnv, DIGEST_EMAIL_ENABLED: "false" },
    });

    expect(result).toEqual({ status: "disabled" });
    expect(deps.client.send).not.toHaveBeenCalled();
    expect(deps.store.recordDelivered).not.toHaveBeenCalled();
  });

  it("uses exactly the single allowlisted environment recipient with no cc or bcc", async () => {
    const deps = dependencies();
    const result = await deliverDigestEmail(digest, {
      ...deps,
      env: enabledEnv,
      now: () => new Date("2026-07-16T09:00:00.000Z"),
    });

    expect(result.status).toBe("delivered");
    expect(deps.messages).toHaveLength(1);
    expect(deps.messages[0]).toEqual({
      from: "DeepIntel <digest@sportsbiz.com>",
      to: ["pm-agent-sshamber@sportsbiz.com"],
      subject: "DeepIntel Daily Digest 2026-07-16",
      text: digest.markdown,
      html: expect.stringContaining("Signal &lt;review required&gt;"),
    });
    expect(Object.keys(deps.messages[0])).not.toContain("cc");
    expect(Object.keys(deps.messages[0])).not.toContain("bcc");
  });

  it("refuses multiple recipients", async () => {
    const deps = dependencies();
    const result = await deliverDigestEmail(digest, {
      ...deps,
      env: { ...enabledEnv, DIGEST_EMAIL_TO: "one@sportsbiz.com,two@sportsbiz.com" },
    });

    expect(result).toEqual({ status: "failed", error: "invalid_digest_email_configuration" });
    expect(deps.client.send).not.toHaveBeenCalled();
    expect(deps.store.recordError).toHaveBeenCalledWith(digest.id, "invalid_digest_email_configuration");
  });

  it("retries transient failure once and no more", async () => {
    const deps = dependencies([503, 503, 200]);
    const result = await deliverDigestEmail(digest, { ...deps, env: enabledEnv });

    expect(result).toEqual({ status: "failed", error: "resend_delivery_failed_status_503" });
    expect(deps.client.send).toHaveBeenCalledTimes(2);
  });

  it("returns a failure without throwing or exposing the secret", async () => {
    const deps = dependencies([400]);
    deps.store.recordError.mockRejectedValueOnce(new Error("audit unavailable"));
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const result = await deliverDigestEmail(digest, { ...deps, env: enabledEnv });

    expect(result.status).toBe("failed");
    expect(JSON.stringify(result)).not.toContain(enabledEnv.RESEND_API_KEY);
    expect(deps.client.send).toHaveBeenCalledTimes(1);
    expect([...log.mock.calls, ...warn.mock.calls, ...error.mock.calls]).toEqual([]);
  });

  it("contains a thrown client failure and retries only once", async () => {
    const deps = dependencies();
    deps.client.send.mockRejectedValue(new Error(`provider failed ${enabledEnv.RESEND_API_KEY}`));

    const result = await deliverDigestEmail(digest, { ...deps, env: enabledEnv });

    expect(result).toEqual({ status: "failed", error: "resend_delivery_failed_status_503" });
    expect(deps.client.send).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain(enabledEnv.RESEND_API_KEY);
  });

  it("records a fallback error and reports sent but unaudited after audit failure", async () => {
    const deps = dependencies([200]);
    deps.store.recordDelivered.mockRejectedValueOnce(new Error("audit unavailable"));

    const result = await deliverDigestEmail(digest, { ...deps, env: enabledEnv });

    expect(result).toEqual({ status: "sent_unaudited", error: "sent_but_delivery_audit_failed" });
    expect(deps.store.recordError).toHaveBeenCalledWith(digest.id, "sent_but_delivery_audit_failed");
  });
});
