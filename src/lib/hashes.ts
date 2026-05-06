// Shared hash helper for the Revenue Engine audit chain.
//
// Every Revenue Engine route (Implementation, Outreach, Approval)
// produces 16-char hex hashes that thread through audit_log so any
// query for a given prospect yields a chain of rows linked by
// (Implementation result_hash) → (Outreach implementation_md_hash) →
// (Outreach result_hash) → (Approval outreach_md_hash).
//
// Centralizing the hash here removes any encoding/normalization drift
// between routes (the RE-3 audit-correlation defect was caused by
// independent hash computations diverging in some way that was not
// reproducible from outside; using one helper everywhere eliminates
// that class of bug by construction).

import { createHash } from "node:crypto";

/**
 * sha256 of a UTF-8 string, hex digest, first 16 chars.
 *
 * Buffer.from(text, "utf8") is explicit about the encoding so a
 * future Node.js change to the default Hash.update(string) behavior
 * cannot silently change our outputs.
 */
export function sha16(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex").slice(0, 16);
}

/** Validates a string looks like a sha16() output. */
export function isSha16(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{16}$/i.test(value);
}
