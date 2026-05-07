// Comms History helpers for the Strategic Revenue Engine.
//
// CH-1 ships only the writer (writeCommsHistory) — CH-2 will add the
// reader for the "Previous outreach to this prospect" panel.
//
// Comms History is the substantive content store for approved
// Outreach.mds drafts. It is intentionally a separate table from
// audit_log; see 0012_comms_history.sql for the rationale.

import { getServiceClient } from "./supabase";
import type { PersonaId } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

export interface CommsHistoryEntry {
  id: string;
  account_id: string | null;
  item_id: string | null;
  persona_id: PersonaId;
  outreach_markdown: string;
  subject: string | null;
  angle_summary: string | null;
  implementation_md_hash: string | null;
  outreach_md_hash: string;
  correlation_id: string | null;
  created_at: string;
}

interface AccountLinkRow {
  account_id: string;
  confidence: number | null;
  created_at: string;
}

/**
 * Resolve the highest-confidence linked account for an item, ordered
 * deterministically (confidence desc, then created_at asc as tiebreak).
 * Returns null if the item has no linked accounts.
 */
export async function resolveLinkedAccountId(
  itemId: string,
  supa: ServiceClient = getServiceClient()
): Promise<string | null> {
  const { data, error } = await supa
    .from("item_account_links")
    .select("account_id, confidence, created_at")
    .eq("item_id", itemId)
    .order("confidence", { ascending: false })
    .order("created_at", { ascending: true });
  if (error) {
    console.warn("[comms-history] item_account_links fetch error:", error.message);
    return null;
  }
  const rows = (data as AccountLinkRow[] | null) || [];
  return rows.length > 0 ? rows[0].account_id : null;
}

export interface WriteCommsHistoryInput {
  itemId: string;
  personaId: PersonaId;
  outreachMarkdown: string;
  outreachMdHash: string;
  implementationMdHash: string | null;
  correlationId: string | null;
  subject: string | null;
  angleSummary: string | null;
}

/**
 * Insert a new comms_history row. Per CH-1 the approval route resolves
 * account_id once at write time (Codex tightener — we capture the
 * link state at the moment of approval, not lazily on read).
 *
 * Throws on insert failure. The approval route catches and returns
 * the error to the client; CH-1 contract is "approval requires
 * persistence" — partial success is not OK on the comms side.
 */
export async function writeCommsHistory(
  input: WriteCommsHistoryInput,
  supa: ServiceClient = getServiceClient()
): Promise<CommsHistoryEntry> {
  const accountId = await resolveLinkedAccountId(input.itemId, supa);

  const { data, error } = await supa
    .from("comms_history")
    .insert({
      account_id: accountId,
      item_id: input.itemId,
      persona_id: input.personaId,
      outreach_markdown: input.outreachMarkdown,
      subject: input.subject,
      angle_summary: input.angleSummary,
      implementation_md_hash: input.implementationMdHash,
      outreach_md_hash: input.outreachMdHash,
      correlation_id: input.correlationId,
    })
    .select(
      "id, account_id, item_id, persona_id, outreach_markdown, subject, angle_summary, implementation_md_hash, outreach_md_hash, correlation_id, created_at"
    )
    .single();
  if (error) {
    throw new Error(`comms_history insert failed: ${error.message}`);
  }
  return data as CommsHistoryEntry;
}

/**
 * Extract the body of "## Subject" from an Outreach.mds string. Same
 * structural assumptions as the Outreach generator's parse() helper.
 * Returns null if no Subject section is found or it's empty.
 */
export function extractOutreachSubject(markdown: string): string | null {
  const idx = markdown.indexOf("## Subject");
  if (idx === -1) return null;
  const after = markdown.slice(idx + "## Subject".length);
  const nextHeading = after.indexOf("\n## ");
  const body = (nextHeading === -1 ? after : after.slice(0, nextHeading)).trim();
  return body || null;
}

/**
 * Server-side fallback for angle_summary. Per CH-1 plan + Codex
 * review: parse the Outreach `## Body` (NOT the subject) and take
 * the first non-empty paragraph, capped at 240 chars. Body ends at
 * `## Needs verification` if present. Returns null if no body found.
 */
export function fallbackAngleFromOutreach(markdown: string): string | null {
  const idx = markdown.indexOf("## Body");
  if (idx === -1) return null;
  const after = markdown.slice(idx + "## Body".length);
  const needsIdx = after.indexOf("\n## Needs verification");
  const bodyEnd = needsIdx === -1 ? after.length : needsIdx;
  const body = after.slice(0, bodyEnd).trim();
  if (!body) return null;
  const firstPara = body.split(/\n{2,}/)[0].trim();
  if (!firstPara) return null;
  return firstPara.length > 240 ? firstPara.slice(0, 240).trimEnd() + "…" : firstPara;
}
