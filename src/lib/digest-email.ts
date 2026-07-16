export type DigestEmail = {
  id: string;
  digestDate: string;
  markdown: string;
};

export type DigestEmailResult =
  | { status: "disabled" }
  | { status: "delivered"; deliveredAt: string }
  | { status: "sent_unaudited"; error: string }
  | { status: "failed"; error: string };

export type ResendMessage = {
  from: string;
  to: [string];
  subject: string;
  text: string;
  html: string;
};

export interface ResendClient {
  send(message: ResendMessage): Promise<{ ok: boolean; status: number }>;
}

type DeliveryStore = {
  recordDelivered(id: string, deliveredAt: string): Promise<void>;
  recordError(id: string, error: string): Promise<void>;
};

type DigestEmailEnvironment = Pick<
  NodeJS.ProcessEnv,
  "RESEND_API_KEY" | "DIGEST_EMAIL_TO" | "DIGEST_EMAIL_FROM" | "DIGEST_EMAIL_ENABLED"
>;

const DEFAULT_RECIPIENT = "pm-agent-sshamber@sportsbiz.com";
const TRANSIENT_STATUSES = new Set([408, 425, 429]);

function isEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

function singleEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (/[,;\r\n]/.test(email)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

function singleSender(value: string): string | null {
  const sender = value.trim();
  if (/[,;\r\n]/.test(sender)) return null;
  const displayMatch = sender.match(/^([^<>]+)\s+<([^<>]+)>$/);
  if (displayMatch) {
    const email = singleEmail(displayMatch[2]);
    const displayName = displayMatch[1].trim();
    return email && displayName ? `${displayName} <${email}>` : null;
  }
  return singleEmail(sender);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isTransient(status: number): boolean {
  return TRANSIENT_STATUSES.has(status) || status >= 500;
}

export function createResendClient(apiKey: string): ResendClient {
  return {
    async send(message) {
      try {
        const response = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(message),
        });
        return { ok: response.ok, status: response.status };
      } catch {
        return { ok: false, status: 503 };
      }
    },
  };
}

async function createDeliveryStore(): Promise<DeliveryStore> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();

  async function update(id: string, values: Record<string, string | null>): Promise<void> {
    const result = await supa.from("sales_intel_digests").update(values).eq("id", id);
    if (result.error) throw new Error("digest delivery audit update failed");
  }

  return {
    recordDelivered: (id, deliveredAt) => update(id, { delivered_at: deliveredAt, delivery_error: null }),
    recordError: (id, error) => update(id, { delivery_error: error }),
  };
}

export async function deliverDigestEmail(
  digest: DigestEmail,
  options: {
    env?: DigestEmailEnvironment;
    client?: ResendClient;
    store?: DeliveryStore;
    now?: () => Date;
  } = {},
): Promise<DigestEmailResult> {
  const env = options.env ?? process.env;
  if (!isEnabled(env.DIGEST_EMAIL_ENABLED)) return { status: "disabled" };

  const recipient = singleEmail(env.DIGEST_EMAIL_TO || DEFAULT_RECIPIENT);
  const sender = singleSender(env.DIGEST_EMAIL_FROM || "");
  const apiKey = env.RESEND_API_KEY?.trim();
  let store: DeliveryStore;
  try {
    store = options.store ?? await createDeliveryStore();
  } catch {
    return { status: "failed", error: "delivery_audit_store_unavailable" };
  }

  if (!recipient || !sender || !apiKey) {
    const error = "invalid_digest_email_configuration";
    try {
      await store.recordError(digest.id, error);
    } catch {
      // Delivery auditing is fail-soft along with delivery itself.
    }
    return { status: "failed", error };
  }

  const message: ResendMessage = {
    from: sender,
    to: [recipient],
    subject: `DeepIntel Daily Digest ${digest.digestDate}`,
    text: digest.markdown,
    html: `<pre style="white-space:pre-wrap;font-family:Arial,sans-serif">${escapeHtml(digest.markdown)}</pre>`,
  };
  const client = options.client ?? createResendClient(apiKey);

  const send = async () => {
    try {
      return await client.send(message);
    } catch {
      return { ok: false, status: 503 };
    }
  };
  let response = await send();
  if (!response.ok && isTransient(response.status)) response = await send();

  if (response.ok) {
    const deliveredAt = (options.now ?? (() => new Date()))().toISOString();
    try {
      await store.recordDelivered(digest.id, deliveredAt);
    } catch {
      const error = "sent_but_delivery_audit_failed";
      try {
        await store.recordError(digest.id, error);
      } catch {
        // The message was sent. Audit failure remains fail-soft.
      }
      return { status: "sent_unaudited", error };
    }
    return { status: "delivered", deliveredAt };
  }

  const error = `resend_delivery_failed_status_${response.status}`;
  try {
    await store.recordError(digest.id, error);
  } catch {
    // A failed audit update must not propagate into the source refresh cron.
  }
  return { status: "failed", error };
}
