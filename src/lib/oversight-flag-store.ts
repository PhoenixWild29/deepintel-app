// Oversight flag store — SO-1.
//
// Writes the structured flags emitted by runOversightAgent() to the
// oversight_flags table. account_id is resolved once at write time
// via the same helper as comms_history (CH-1) so the SO-2 reader can
// pivot by account when the prospect is linked.
//
// All-or-none insert: per Codex SO-1 plan-only review, flag persistence
// must be atomic. A partial-success insert would leave the audit row
// claiming N flags landed when only M did. The route catches a throw
// here and stamps oversight_run_status='store_error' (distinct from
// agent-side errors).

import { resolveLinkedAccountId } from "./comms-history";
import { getServiceClient } from "./supabase";
import type { ParsedFlag } from "./oversight-agent";
import type {
  OversightFlag,
  OversightFlagResolutionAction,
  OversightFlagStatus,
  OversightFlagStatusFilter,
  OversightFlagSummary,
  OversightSourceArtifact,
  PersonaId,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

// SO-2 reader cap. Higher than COMMS_HISTORY_ENTRY_CAP=50 because
// flags accumulate faster than approved touches (one Implementation
// + Outreach cycle can emit several flags; SO-3 regenerate loops can
// multiply that). 100 is still bounded for a panel render.
//
// Note: this is a server-side constant. The UI does NOT import it —
// per Codex SO-2 tightener, the UI reads cap from the reader's
// OversightFlagSummary.cap field instead, so we don't pull a server-
// only module (with its supabase service-role import surface) into a
// client component.
export const OVERSIGHT_FLAGS_ENTRY_CAP = 100;

export interface WriteOversightFlagsInput {
  itemId: string;
  sourceArtifact: OversightSourceArtifact;
  sourceCorrelationId: string;
  sourceResultHash: string;
  oversightCorrelationId: string;
  flags: ParsedFlag[];
}

export interface WriteOversightFlagsResult {
  flagIds: string[];
  accountId: string | null;
}

/**
 * Insert all parsed flags for a single oversight run as one batched
 * insert. Returns the inserted row IDs (used for audit provenance per
 * Codex tightener) and the resolved account_id (already resolved
 * once on the route side, but returned here for forensic clarity).
 *
 * Zero-flag short-circuit: when the agent emits an empty array, the
 * route still records oversight_run_status='ok' but doesn't call this
 * function. So this writer assumes flags.length > 0; an empty array
 * would still work but it's an antipattern (no insert, empty result).
 *
 * Throws on insert failure. The route catches and surfaces
 * oversight_run_status='store_error' to audit; the route itself does
 * NOT fail the parent generation request — Implementation/Outreach
 * still ships, the audit just records the persistence failure.
 */
export async function writeOversightFlags(
  input: WriteOversightFlagsInput,
  supa: ServiceClient = getServiceClient()
): Promise<WriteOversightFlagsResult> {
  const accountId = await resolveLinkedAccountId(input.itemId, supa);

  if (input.flags.length === 0) {
    return { flagIds: [], accountId };
  }

  const rows = input.flags.map((f) => ({
    account_id: accountId,
    item_id: input.itemId,
    source_artifact: input.sourceArtifact,
    source_correlation_id: input.sourceCorrelationId,
    source_result_hash: input.sourceResultHash,
    severity: f.severity,
    quoted_claim: f.quoted_claim,
    source_grounded_against: f.source_grounded_against,
    explanation: f.explanation,
    oversight_correlation_id: input.oversightCorrelationId,
    // status defaults to 'open' at the DB layer per the migration.
  }));

  const { data, error } = await supa
    .from("oversight_flags")
    .insert(rows)
    .select("id");

  if (error) {
    throw new Error(`oversight_flags insert failed: ${error.message}`);
  }

  const flagIds = ((data as { id: string }[] | null) || []).map((r) => r.id);
  return { flagIds, accountId };
}

// ---------------------------------------------------------------------------
// SO-2 reader for the "Oversight flags" panel. Mirrors the join-key
// resolution + true-count pattern from getCommsHistoryForProspect (CH-2).
//
// Codex SO-2 tightener: counts must be internally consistent with the
// row set returned. We run a 4-way exact-count query (total + per-
// severity) under the same status filter the rows query uses, so a
// cap-engaged response still reports accurate counts. Client-side
// bucketing of capped entries would lie when the cap engages.
//
// Default status filter is "open" — the panel only renders open flags
// (resolved flags slide out per spec §4). SO-3 (and beyond) will use
// status="all" for the resolved/audit view.
// ---------------------------------------------------------------------------

interface RawOversightFlagRow {
  id: string;
  account_id: string | null;
  item_id: string | null;
  source_artifact: OversightSourceArtifact;
  source_correlation_id: string;
  source_result_hash: string;
  severity: "high" | "medium" | "low";
  quoted_claim: string;
  source_grounded_against: string;
  explanation: string;
  status: "open" | "acknowledged" | "escalated" | "regenerated";
  resolved_by_persona_id: string | null;
  resolved_reason: string | null;
  resolved_at: string | null;
  oversight_correlation_id: string;
  created_at: string;
}

export interface GetOversightFlagsOptions {
  status?: OversightFlagStatusFilter;
}

/**
 * Read oversight_flags for a prospect, with join-key resolution
 * matching the comms_history reader (account_id when linked + item_id
 * orphan rows; item_id only when unlinked).
 *
 * Returns capped entries + per-severity exact counts, all consistent
 * with the same status filter. Row order is created_at desc (most
 * recent first); the panel displays severity badges so the UI can
 * still highlight High flags even when older High flags fall outside
 * the cap.
 */
export async function getOversightFlagsForProspect(
  itemId: string,
  options: GetOversightFlagsOptions = {},
  supa: ServiceClient = getServiceClient()
): Promise<OversightFlagSummary> {
  const statusFilter: OversightFlagStatusFilter = options.status ?? "open";
  const accountId = await resolveLinkedAccountId(itemId, supa);
  const joinKey: OversightFlagSummary["join_key"] = accountId
    ? { kind: "account_id", value: accountId }
    : { kind: "item_id", value: itemId };

  // Build the join-key filter string once; reuse across all 5 queries
  // so the counts and the entries reflect the same underlying row set.
  // The filter chain is inlined per query because Supabase's PostgREST
  // builder types are recursive — wrapping them in a generic helper
  // hits TS error 2589 ("excessively deep"). Slight duplication, no
  // behavioral cost.
  const orFilter = accountId
    ? `account_id.eq.${accountId},item_id.eq.${itemId}`
    : null;

  let totalCountQuery = supa
    .from("oversight_flags")
    .select("*", { count: "exact", head: true });
  let highCountQuery = supa
    .from("oversight_flags")
    .select("*", { count: "exact", head: true });
  let mediumCountQuery = supa
    .from("oversight_flags")
    .select("*", { count: "exact", head: true });
  let lowCountQuery = supa
    .from("oversight_flags")
    .select("*", { count: "exact", head: true });
  let rowsQuery = supa
    .from("oversight_flags")
    .select(
      "id, account_id, item_id, source_artifact, source_correlation_id, source_result_hash, severity, quoted_claim, source_grounded_against, explanation, status, resolved_by_persona_id, resolved_reason, resolved_at, oversight_correlation_id, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(OVERSIGHT_FLAGS_ENTRY_CAP);

  if (orFilter) {
    totalCountQuery = totalCountQuery.or(orFilter);
    highCountQuery = highCountQuery.or(orFilter);
    mediumCountQuery = mediumCountQuery.or(orFilter);
    lowCountQuery = lowCountQuery.or(orFilter);
    rowsQuery = rowsQuery.or(orFilter);
  } else {
    totalCountQuery = totalCountQuery.eq("item_id", itemId);
    highCountQuery = highCountQuery.eq("item_id", itemId);
    mediumCountQuery = mediumCountQuery.eq("item_id", itemId);
    lowCountQuery = lowCountQuery.eq("item_id", itemId);
    rowsQuery = rowsQuery.eq("item_id", itemId);
  }

  if (statusFilter === "open") {
    totalCountQuery = totalCountQuery.eq("status", "open");
    highCountQuery = highCountQuery.eq("status", "open");
    mediumCountQuery = mediumCountQuery.eq("status", "open");
    lowCountQuery = lowCountQuery.eq("status", "open");
    rowsQuery = rowsQuery.eq("status", "open");
  }

  highCountQuery = highCountQuery.eq("severity", "high");
  mediumCountQuery = mediumCountQuery.eq("severity", "medium");
  lowCountQuery = lowCountQuery.eq("severity", "low");

  const [totalRes, highRes, mediumRes, lowRes, rowsRes] = await Promise.all([
    totalCountQuery,
    highCountQuery,
    mediumCountQuery,
    lowCountQuery,
    rowsQuery,
  ]);

  if (totalRes.error) throw new Error(`oversight_flags total count failed: ${totalRes.error.message}`);
  if (highRes.error) throw new Error(`oversight_flags high count failed: ${highRes.error.message}`);
  if (mediumRes.error) throw new Error(`oversight_flags medium count failed: ${mediumRes.error.message}`);
  if (lowRes.error) throw new Error(`oversight_flags low count failed: ${lowRes.error.message}`);
  if (rowsRes.error) throw new Error(`oversight_flags fetch failed: ${rowsRes.error.message}`);

  const rawRows = (rowsRes.data as RawOversightFlagRow[] | null) || [];
  // Defensive dedupe-by-id since the OR-filter can theoretically return
  // overlapping rows when both account_id and item_id match the same row.
  const seen = new Set<string>();
  const entries: OversightFlag[] = [];
  for (const r of rawRows) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    entries.push({
      id: r.id,
      account_id: r.account_id,
      item_id: r.item_id,
      source_artifact: r.source_artifact,
      source_correlation_id: r.source_correlation_id,
      source_result_hash: r.source_result_hash,
      severity: r.severity,
      quoted_claim: r.quoted_claim,
      source_grounded_against: r.source_grounded_against,
      explanation: r.explanation,
      status: r.status,
      resolved_by_persona_id: r.resolved_by_persona_id as PersonaId | null,
      resolved_reason: r.resolved_reason,
      resolved_at: r.resolved_at,
      oversight_correlation_id: r.oversight_correlation_id,
      created_at: r.created_at,
    });
  }

  return {
    status_filter: statusFilter,
    total_count: totalRes.count ?? entries.length,
    high_count: highRes.count ?? 0,
    medium_count: mediumRes.count ?? 0,
    low_count: lowRes.count ?? 0,
    entries,
    join_key: joinKey,
    cap: OVERSIGHT_FLAGS_ENTRY_CAP,
  };
}

// ---------------------------------------------------------------------------
// SO-3a resolution helper. Maps the resolution verb (action) to the
// persisted past-tense status value (per Codex tightener — the DB
// CHECK only accepts 'acknowledged'|'escalated'|'regenerated' as
// status, NOT the verb). Idempotent: the UPDATE has WHERE status=
// 'open' so a double-click can't overwrite resolved_by/resolved_at/
// resolved_reason. When rowsAffected===0, the caller distinguishes
// "already resolved" (409 with the current row) from "not found"
// (404) via a follow-up SELECT.
// ---------------------------------------------------------------------------

const RESOLVED_REASON_MAX = 1000;

function actionToStatus(action: OversightFlagResolutionAction): OversightFlagStatus {
  switch (action) {
    case "acknowledge":
      return "acknowledged";
    case "escalate":
      return "escalated";
  }
}

export interface ResolveOversightFlagInput {
  flagId: string;
  action: OversightFlagResolutionAction;
  reason: string | null;
  resolvedByPersonaId: PersonaId;
}

export type ResolveOversightFlagResult =
  | { ok: true; flag: OversightFlag }
  | { ok: false; conflict: "not_found" }
  | { ok: false; conflict: "already_resolved"; current: OversightFlag };

const FULL_FLAG_COLUMNS =
  "id, account_id, item_id, source_artifact, source_correlation_id, source_result_hash, severity, quoted_claim, source_grounded_against, explanation, status, resolved_by_persona_id, resolved_reason, resolved_at, oversight_correlation_id, created_at";

function rawRowToFlag(r: RawOversightFlagRow): OversightFlag {
  return {
    id: r.id,
    account_id: r.account_id,
    item_id: r.item_id,
    source_artifact: r.source_artifact,
    source_correlation_id: r.source_correlation_id,
    source_result_hash: r.source_result_hash,
    severity: r.severity,
    quoted_claim: r.quoted_claim,
    source_grounded_against: r.source_grounded_against,
    explanation: r.explanation,
    status: r.status,
    resolved_by_persona_id: r.resolved_by_persona_id as PersonaId | null,
    resolved_reason: r.resolved_reason,
    resolved_at: r.resolved_at,
    oversight_correlation_id: r.oversight_correlation_id,
    created_at: r.created_at,
  };
}

export async function resolveOversightFlag(
  input: ResolveOversightFlagInput,
  supa: ServiceClient = getServiceClient()
): Promise<ResolveOversightFlagResult> {
  const trimmedReason = input.reason ? input.reason.trim().slice(0, RESOLVED_REASON_MAX) : null;
  const persistedReason = trimmedReason && trimmedReason.length > 0 ? trimmedReason : null;
  const nextStatus = actionToStatus(input.action);

  const { data, error } = await supa
    .from("oversight_flags")
    .update({
      status: nextStatus,
      resolved_by_persona_id: input.resolvedByPersonaId,
      resolved_reason: persistedReason,
      resolved_at: new Date().toISOString(),
    })
    .eq("id", input.flagId)
    .eq("status", "open")
    .select(FULL_FLAG_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(`oversight_flags update failed: ${error.message}`);
  }

  if (data) {
    return { ok: true, flag: rawRowToFlag(data as RawOversightFlagRow) };
  }

  // Update affected zero rows. Either the flag is already resolved
  // OR doesn't exist. SELECT by id (no status filter) to distinguish.
  const { data: lookup, error: lookupError } = await supa
    .from("oversight_flags")
    .select(FULL_FLAG_COLUMNS)
    .eq("id", input.flagId)
    .maybeSingle();

  if (lookupError) {
    throw new Error(`oversight_flags lookup failed: ${lookupError.message}`);
  }

  if (!lookup) {
    return { ok: false, conflict: "not_found" };
  }

  return { ok: false, conflict: "already_resolved", current: rawRowToFlag(lookup as RawOversightFlagRow) };
}
