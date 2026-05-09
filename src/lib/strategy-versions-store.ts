// Strategy versions store helpers — SD-2 + SD-3.
//
// SD-1 introduced the strategy_versions table + the dormant Strategy
// Dev Agent. SD-2 added getCurrentApprovedVersion + insertStrategyDraft
// to wire the admin POST that runs the agent. SD-3 adds the read +
// write helpers the version-history + Reviewer-approval surfaces need:
//
//   - getCurrentApprovedVersion(): the current canonical row.
//   - insertStrategyDraft(): create a draft row after agent success.
//   - listStrategyVersions(): metadata-only list for the history view.
//   - getStrategyVersionById(): full row including rendered_markdown.
//   - approveStrategyVersion(): RPC call that atomically archives the
//     prior canonical and approves the target row. Backed by the
//     plpgsql function approve_strategy_version() in migration 0016.
//
// All helpers throw on DB error; the routes catch and 500 with audit.

import { getServiceClient } from "./supabase";
import type {
  PersonaId,
  StrategyVersion,
  StrategyVersionSummary,
  StrategyVersionStatus,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

const FULL_VERSION_COLUMNS =
  "id, version_number, status, author_persona_id, approver_persona_id, rendered_markdown, input_certifications, input_locations, input_capabilities, input_tech_stack_and_tools, input_pricing_including_surge, input_recruiting_ability, input_goals_and_expectations, input_compliance_boundary, agent_correlation_id, approval_notes, approved_at, archived_at, created_at";

interface RawStrategyRow {
  id: string;
  version_number: string | null;
  status: "draft" | "approved" | "archived";
  author_persona_id: string | null;
  approver_persona_id: string | null;
  rendered_markdown: string;
  input_certifications: string | null;
  input_locations: string | null;
  input_capabilities: string | null;
  input_tech_stack_and_tools: string | null;
  input_pricing_including_surge: string | null;
  input_recruiting_ability: string | null;
  input_goals_and_expectations: string | null;
  input_compliance_boundary: string;
  agent_correlation_id: string;
  approval_notes: string | null;
  approved_at: string | null;
  archived_at: string | null;
  created_at: string;
}

function rawToVersion(r: RawStrategyRow): StrategyVersion {
  return {
    ...r,
    author_persona_id: r.author_persona_id as PersonaId | null,
    approver_persona_id: r.approver_persona_id as PersonaId | null,
  };
}

/**
 * Read the currently-canonical strategy_versions row. The DB-level
 * unique partial index on status='approved' guarantees at most one;
 * deterministic ordering on approved_at desc is defensive.
 *
 * Returns null when no approved row exists. Post-SD-1 the v0.1 seed
 * guarantees one always exists.
 */
export async function getCurrentApprovedVersion(
  supa: ServiceClient = getServiceClient()
): Promise<StrategyVersion | null> {
  const { data, error } = await supa
    .from("strategy_versions")
    .select(FULL_VERSION_COLUMNS)
    .eq("status", "approved")
    .order("approved_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`strategy_versions read failed: ${error.message}`);
  }
  if (!data) return null;
  return rawToVersion(data as RawStrategyRow);
}

export interface InsertStrategyDraftInput {
  authorPersonaId: PersonaId;
  agentCorrelationId: string;
  renderedMarkdown: string;
  inputs: {
    certifications: string | null;
    locations: string | null;
    capabilities: string | null;
    tech_stack_and_tools: string | null;
    pricing_including_surge: string | null;
    recruiting_ability: string | null;
    goals_and_expectations: string | null;
  };
  complianceBoundary: string;
}

/**
 * INSERT a new strategy_versions row with status='draft'. version_number,
 * approver_persona_id, approved_at, archived_at all stay NULL — the
 * lifecycle CHECKs from 0015 only require those for status='approved'
 * and status='archived'. SD-3 approval flow promotes the draft to
 * approved with a version_number assigned at that time.
 *
 * Returns the inserted row's id. Throws on DB error.
 */
export async function insertStrategyDraft(
  input: InsertStrategyDraftInput,
  supa: ServiceClient = getServiceClient()
): Promise<{ id: string }> {
  const { data, error } = await supa
    .from("strategy_versions")
    .insert({
      status: "draft",
      author_persona_id: input.authorPersonaId,
      rendered_markdown: input.renderedMarkdown,
      input_certifications: input.inputs.certifications,
      input_locations: input.inputs.locations,
      input_capabilities: input.inputs.capabilities,
      input_tech_stack_and_tools: input.inputs.tech_stack_and_tools,
      input_pricing_including_surge: input.inputs.pricing_including_surge,
      input_recruiting_ability: input.inputs.recruiting_ability,
      input_goals_and_expectations: input.inputs.goals_and_expectations,
      input_compliance_boundary: input.complianceBoundary,
      agent_correlation_id: input.agentCorrelationId,
    })
    .select("id")
    .maybeSingle();
  if (error) {
    throw new Error(`strategy_versions draft insert failed: ${error.message}`);
  }
  if (!data) {
    throw new Error("strategy_versions draft insert returned no row");
  }
  return { id: (data as { id: string }).id };
}

interface RawStrategyVersionSummary {
  id: string;
  version_number: string | null;
  status: StrategyVersionStatus;
  author_persona_id: string | null;
  approver_persona_id: string | null;
  agent_correlation_id: string;
  approval_notes: string | null;
  approved_at: string | null;
  archived_at: string | null;
  created_at: string;
  rendered_markdown_length: number | null;
}

function rawToSummary(r: RawStrategyVersionSummary): StrategyVersionSummary {
  return {
    id: r.id,
    version_number: r.version_number,
    status: r.status,
    author_persona_id: r.author_persona_id as PersonaId | null,
    approver_persona_id: r.approver_persona_id as PersonaId | null,
    agent_correlation_id: r.agent_correlation_id,
    approval_notes: r.approval_notes,
    approved_at: r.approved_at,
    archived_at: r.archived_at,
    created_at: r.created_at,
    rendered_markdown_length: r.rendered_markdown_length ?? 0,
  };
}

/**
 * List strategy_versions newest first via the SQL summary function so
 * the wire payload carries a computed length(rendered_markdown)
 * instead of the markdown body itself. Caps at 200 rows server-side
 * (defined in the function definition) — that covers roughly two
 * years of weekly drafts plus periodic approvals.
 */
export async function listStrategyVersions(
  supa: ServiceClient = getServiceClient()
): Promise<StrategyVersionSummary[]> {
  const { data, error } = await supa.rpc("list_strategy_versions_summary");
  if (error) {
    throw new Error(`strategy_versions list failed: ${error.message}`);
  }
  return ((data ?? []) as RawStrategyVersionSummary[]).map(rawToSummary);
}

/**
 * Read a single full strategy_versions row by id. Used by the version
 * detail surface and by the diff view (which needs both rows' rendered
 * markdown). Returns null when no row matches.
 */
export async function getStrategyVersionById(
  id: string,
  supa: ServiceClient = getServiceClient()
): Promise<StrategyVersion | null> {
  const { data, error } = await supa
    .from("strategy_versions")
    .select(FULL_VERSION_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw new Error(`strategy_versions detail read failed: ${error.message}`);
  }
  if (!data) return null;
  return rawToVersion(data as RawStrategyRow);
}

export interface ApproveStrategyVersionInput {
  targetId: string;
  versionNumber: string;
  approverPersonaId: PersonaId;
  approvalNotes: string | null;
}

/**
 * Codex SD-3 #5 + #6: a typed error class that preserves the
 * structured Postgres error code from supabase-js. The route layer
 * uses .code to map specific errors (e.g. 23505 unique violation
 * on duplicate version_number) to 4xx responses without resorting
 * to substring matching on a stringified message that may be
 * truncated or formatted differently across PostgREST versions.
 */
export class StrategyVersionsRpcError extends Error {
  readonly code: string | null;
  readonly details: string | null;
  readonly hint: string | null;
  constructor(
    message: string,
    code: string | null,
    details: string | null,
    hint: string | null
  ) {
    super(message);
    this.name = "StrategyVersionsRpcError";
    this.code = code;
    this.details = details;
    this.hint = hint;
  }
}

/**
 * Atomically archive the current canonical and approve the target row
 * via the plpgsql approve_strategy_version() function from migration
 * 0016. Both transitions (draft -> approved, archived -> approved) go
 * through this single path so the unique-partial-index invariant on
 * status='approved' is never violated mid-transaction.
 *
 * Throws StrategyVersionsRpcError on DB error (preserving the
 * Postgres code/details/hint) or a plain Error on shape problems.
 * The route layer translates errors to 4xx/500.
 */
export async function approveStrategyVersion(
  input: ApproveStrategyVersionInput,
  supa: ServiceClient = getServiceClient()
): Promise<{ id: string }> {
  const { data, error } = await supa.rpc("approve_strategy_version", {
    p_target_id: input.targetId,
    p_version_number: input.versionNumber,
    p_approver_persona_id: input.approverPersonaId,
    p_approval_notes: input.approvalNotes,
  });
  if (error) {
    throw new StrategyVersionsRpcError(
      `approve_strategy_version failed: ${error.message}`,
      error.code ?? null,
      error.details ?? null,
      error.hint ?? null
    );
  }
  // The function returns the target id as uuid; supabase-js surfaces
  // it as a string in `data`. Defensive coerce so we never return
  // undefined to the caller.
  const id = typeof data === "string" ? data : input.targetId;
  return { id };
}
