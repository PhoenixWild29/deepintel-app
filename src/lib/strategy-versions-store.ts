// Strategy versions store helpers — SD-2.
//
// SD-1 introduced the strategy_versions table + the dormant Strategy
// Dev Agent. SD-2 wires the admin POST that runs the agent and INSERTs
// drafts. These helpers cover the read + write paths the SD-2 route
// needs:
//
//   - getCurrentApprovedVersion(): the current canonical row, used to
//     hydrate initial state for the admin form AND to source the
//     verbatim Compliance and Privacy Boundary that the agent must
//     preserve unchanged. Spec §6 calls this column "immutable through
//     this surface" — the client never sends it; the server reads it
//     here.
//
//   - insertStrategyDraft(): atomic insert of a new draft row after
//     the agent succeeds. version_number stays NULL (Reviewer assigns
//     at SD-3 approval time per spec §2.3). Returns the new row id.
//
// Both throw on DB error; the route catches and 500s with audit.

import { getServiceClient } from "./supabase";
import type { PersonaId, StrategyVersion } from "@/types";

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
