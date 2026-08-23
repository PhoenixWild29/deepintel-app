/**
 * Render an existing public URL without fabricating or rewriting it.
 * Invalid, absent, and unknown values deliberately produce no output.
 */
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

function parsedPublicUrl(value: unknown): string {
  const stored = typeof value === "string" ? value.trim() : "";
  if (!stored || stored === "unknown") return "";
  if (CONTROL_CHAR_RE.test(stored)) return "";

  try {
    const parsed = new URL(stored);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return parsed.href;
  } catch {
    return "";
  }
}

export function canonicalDigestPublicUrl(value: unknown): string {
  const href = parsedPublicUrl(value);
  if (!href) return "";
  const parsed = new URL(href);
  parsed.hash = "";
  if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.href;
}

export function digestPublicUrlSuffix(value: unknown): string {
  const href = parsedPublicUrl(value);
  return href ? `; URL: ${href}` : "";
}
