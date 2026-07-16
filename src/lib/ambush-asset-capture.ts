import { getServiceClient } from "@/lib/supabase";
import { SOURCE_UA } from "@/lib/sources/sports-source-utils";
type ServiceClient = ReturnType<typeof getServiceClient>;
type AssetKind = "image" | "video" | "page";
type CaptureResult = { captured: number; status: "ok" | "skipped" | "error" };
const MAX_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 8_000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
function httpUrl(value: string, base?: URL): URL | null {
  try {
    const parsed = new URL(value, base);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

async function readBounded(response: Response): Promise<string> {
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) throw new Error("response exceeds 512KB");
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("response exceeds 512KB");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

function metaAssets(html: string, base: URL): Array<{ kind: AssetKind; url: string }> {
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? html;
  const assets: Array<{ kind: AssetKind; url: string }> = [];
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = new Map<string, string>();
    for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/gi)) {
      attrs.set(match[1].toLowerCase(), match[3]);
    }
    const name = (attrs.get("property") ?? attrs.get("name") ?? "").toLowerCase();
    const kind = name === "og:image" || name === "twitter:image"
      ? "image"
      : name === "og:video" || name === "og:video:url"
        ? "video"
        : null;
    const parsed = kind ? httpUrl((attrs.get("content") ?? "").replace(/&amp;/gi, "&"), base) : null;
    if (kind && parsed && !assets.some((asset) => asset.url === parsed.toString())) {
      assets.push({ kind, url: parsed.toString() });
    }
  }
  return assets;
}

export async function captureSignalAssets(
  signalId: string,
  sourceUrl: string,
  supa: ServiceClient = getServiceClient()
): Promise<CaptureResult> {
  const original = httpUrl(sourceUrl);
  if (!original) return { captured: 0, status: "skipped" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let captured = 0;
  try {
    let current = original;
    let response: Response;
    for (let redirects = 0; ; redirects++) {
      response = await fetch(current, {
        redirect: "manual",
        headers: { "User-Agent": SOURCE_UA, Accept: "text/html,application/xhtml+xml" },
        signal: controller.signal,
      });
      if (!REDIRECTS.has(response.status)) break;
      if (redirects >= MAX_REDIRECTS) throw new Error("too many redirects");
      const next = httpUrl(response.headers.get("location") ?? "", current);
      if (!next) throw new Error("invalid redirect");
      current = next;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (!/^(?:text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get("content-type") ?? "")) {
      return { captured: 0, status: "skipped" };
    }

    const html = await readBounded(response);
    const sourceChannel = original.hostname;
    const rows = [
      { signal_id: signalId, kind: "page" as const, url: original.toString(), caption: "", source_channel: sourceChannel, verified: false },
      ...metaAssets(html, current).filter((asset, index, all) => all.findIndex((row) => row.kind === asset.kind) === index).slice(0, 2).map((asset) => ({
        signal_id: signalId, ...asset, caption: "", source_channel: sourceChannel, verified: false,
      })),
    ];
    let failed = false;
    for (const row of rows) {
      const { error } = await supa.from("ambush_signal_assets").insert(row);
      if (!error) captured++;
      else if (error.code !== "23505") failed = true;
    }
    return { captured, status: failed ? "error" : "ok" };
  } catch (error: unknown) {
    console.warn("[ambush_asset_capture] capture failed:", error instanceof Error ? error.message : String(error));
    return { captured, status: "error" };
  } finally {
    clearTimeout(timer);
  }
}

export const ambushAssetCaptureTestHooks = { metaAssets };
