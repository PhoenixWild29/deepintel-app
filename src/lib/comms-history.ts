// Comms History helpers for the Strategic Revenue Engine.
//
// CH-1 ships only the writer (writeCommsHistory) — CH-2 will add the
// reader for the "Previous outreach to this prospect" panel.
//
// Comms History is the substantive content store for approved
// Outreach.mds drafts. It is intentionally a separate table from
// audit_log; see 0012_comms_history.sql for the rationale.

import { getServiceClient } from "./supabase";
import type {
  CommsHistoryEntryFull,
  CommsHistoryEntrySummary,
  CommsHistorySummary,
  PersonaId,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

// CH-2 cap on entries returned from the reader. true `total_count`
// is computed separately so the UI can show "Showing most recent N
// of M" when the cap kicks in.
export const COMMS_HISTORY_ENTRY_CAP = 50;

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

// ---------------------------------------------------------------------------
// CH-2: reader for the "Previous outreach to this prospect" panel.
//
// Join-key resolution (per spec + Codex tightener):
//   - If the current item has a linked account: query
//     account_id = resolvedAccountId OR item_id = currentItemId.
//     Including same-item orphan rows (rows whose account_id is null
//     because the link didn't exist at approval time) preserves
//     history that a strict account-only filter would silently drop.
//   - If the current item is unlinked: query item_id = currentItemId.
//
// `total_count` is the true DB count for the query (NOT entries.length)
// so the UI can render "Showing most recent N of M" when the
// COMMS_HISTORY_ENTRY_CAP soft limit kicks in. We run two queries:
// one with `head: true, count: 'exact'` for the count, one for the
// capped row data. Slightly more network, but the alternative is
// counting client-side which would lie if the cap engaged.
// ---------------------------------------------------------------------------

interface RawCommsRow {
  id: string;
  created_at: string;
  persona_id: PersonaId;
  subject: string | null;
  angle_summary: string | null;
  outreach_markdown: string;
  account_id: string | null;
  item_id: string | null;
  correlation_id: string | null;
  profiles: { name: string }[] | { name: string } | null;
}

function pickProfileName(field: RawCommsRow["profiles"]): string | null {
  if (!field) return null;
  if (Array.isArray(field)) return field[0]?.name ?? null;
  return field.name ?? null;
}

/**
 * Read prior comms_history rows for a prospect. Caller has already
 * validated the item_id and prospect eligibility (route does this
 * via getProspectFullSignal()); this helper just runs the query.
 *
 * Two queries (count + capped rows) merged client-side. If the linked
 * account branch fires, dedupe by row id since the OR-filter can
 * theoretically return overlapping rows where both account_id and
 * item_id match. In practice that's the same row, so dedupe is just
 * defensive.
 */
export async function getCommsHistoryForProspect(
  itemId: string,
  supa: ServiceClient = getServiceClient()
): Promise<CommsHistorySummary> {
  const accountId = await resolveLinkedAccountId(itemId, supa);
  const joinKey: CommsHistorySummary["join_key"] = accountId
    ? { kind: "account_id", value: accountId }
    : { kind: "item_id", value: itemId };

  // Build the filter clause. Supabase's .or() takes a comma-separated
  // PostgREST filter string. We need both branches when linked so the
  // same-item orphan rows surface; just item_id when unlinked.
  let countQuery = supa
    .from("comms_history")
    .select("*", { count: "exact", head: true });
  let rowsQuery = supa
    .from("comms_history")
    .select(
      "id, created_at, persona_id, subject, angle_summary, outreach_markdown, account_id, item_id, correlation_id, profiles:persona_id(name)"
    )
    .order("created_at", { ascending: false })
    .limit(COMMS_HISTORY_ENTRY_CAP);

  if (accountId) {
    const orFilter = `account_id.eq.${accountId},item_id.eq.${itemId}`;
    countQuery = countQuery.or(orFilter);
    rowsQuery = rowsQuery.or(orFilter);
  } else {
    countQuery = countQuery.eq("item_id", itemId);
    rowsQuery = rowsQuery.eq("item_id", itemId);
  }

  const [countRes, rowsRes] = await Promise.all([countQuery, rowsQuery]);
  if (countRes.error) {
    throw new Error(`comms_history count failed: ${countRes.error.message}`);
  }
  if (rowsRes.error) {
    throw new Error(`comms_history fetch failed: ${rowsRes.error.message}`);
  }

  const rawRows = (rowsRes.data as RawCommsRow[] | null) || [];
  const seen = new Set<string>();
  const entries: CommsHistoryEntryFull[] = [];
  for (const r of rawRows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    entries.push({
      id: r.id,
      created_at: r.created_at,
      persona_id: r.persona_id,
      persona_name: pickProfileName(r.profiles),
      subject: r.subject,
      angle_summary: r.angle_summary,
      outreach_markdown: r.outreach_markdown,
      correlation_id: r.correlation_id,
    });
  }

  const totalCount = countRes.count ?? entries.length;
  const mostRecent: CommsHistoryEntrySummary | null = entries.length > 0
    ? {
        id: entries[0].id,
        created_at: entries[0].created_at,
        persona_id: entries[0].persona_id,
        persona_name: entries[0].persona_name,
        subject: entries[0].subject,
        angle_summary: entries[0].angle_summary,
      }
    : null;

  return {
    total_count: totalCount,
    most_recent: mostRecent,
    entries,
    join_key: joinKey,
    cap: COMMS_HISTORY_ENTRY_CAP,
  };
}
