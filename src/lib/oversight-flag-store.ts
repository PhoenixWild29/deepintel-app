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
import type { OversightSourceArtifact } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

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
