/**
 * Render an existing public URL without fabricating or rewriting it.
 * Invalid, absent, and unknown values deliberately produce no output.
 */
export function digestPublicUrlSuffix(value: unknown): string {
  const stored = typeof value === "string" ? value.trim() : "";
  if (!stored || stored === "unknown") return "";

  try {
    const parsed = new URL(stored);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "";
    return `; URL: ${stored}`;
  } catch {
    return "";
  }
}
