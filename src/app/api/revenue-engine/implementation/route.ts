// POST /api/revenue-engine/implementation
// Body: { item_id: string }
//
// Generates the Implementation.md brief for the selected prospect by
// running the Research Agent against the prospect's full signal +
// verbatim Strategy.md content from the canonical Plan file.
//
// Auth-gated by B4b session. Service-role for the read; LLM call via
// the existing claude.ts wrapper.
//
// RE-3a: the response includes `result_hash` so the Outreach route
// can validate cross-route hash continuity. The audit row's
// `result_hash` is the SAME value that goes into the response —
// computed once via the shared sha16() helper, threaded through.
// Length + correlation_id are stored as audit metadata for forensics;
// raw markdown content is never persisted in audit_log.

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { getStrategyMarkdown } from "@/lib/strategy-md";
import {
  getProspectFullSignal,
  ProspectIneligibleError,
  ProspectNotFoundError,
} from "@/lib/revenue-engine";
import { generateImplementation } from "@/lib/implementation-generator";
import { getEntityContextForItem, type ItemEntityContext } from "@/lib/entity-context";
import {
  getRelationshipContextForSignal,
  type RelationshipContext,
} from "@/lib/relationship-context";
import { runOversightAgent } from "@/lib/oversight-agent";
import { writeOversightFlags } from "@/lib/oversight-flag-store";
import { sha16 } from "@/lib/hashes";
import type { OversightRunStatus } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  if (!itemId || !UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }

  let signal;
  try {
    signal = await getProspectFullSignal(itemId);
  } catch (e: unknown) {
    if (e instanceof ProspectNotFoundError) {
      return NextResponse.json({ error: e.message }, { status: 404 });
    }
    if (e instanceof ProspectIneligibleError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/implementation] hydrate error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  // BP-5 round-2: fetch Strategy.md AND entity portfolio context in
  // parallel. Strategy.md fetch failure is fatal (the brief cannot be
  // produced without it); entity context fetch failure is non-blocking
  // and falls through with entityContext=null. Both reads are
  // independent, so running them in parallel saves the latency that the
  // sequential version paid for no reason.
  let entityContext: ItemEntityContext | null = null;
  let entityContextReadStatus: "ok" | "error" = "ok";
  let entityContextError: string | null = null;
  let relationshipContext: RelationshipContext | null = null;
  let relationshipContextReadStatus: "ok" | "error" = "ok";
  let relationshipContextError: string | null = null;

  const [strategyResult, entityResult, relationshipResult] = await Promise.all([
    getStrategyMarkdown().then(
      (v) => ({ ok: true as const, value: v }),
      (e: unknown) => ({ ok: false as const, err: e })
    ),
    getEntityContextForItem(itemId).then(
      (v) => ({ ok: true as const, value: v }),
      (e: unknown) => ({ ok: false as const, err: e })
    ),
    getRelationshipContextForSignal(signal).then(
      (v) => ({ ok: true as const, value: v }),
      (e: unknown) => ({ ok: false as const, err: e })
    ),
  ]);

  if (!strategyResult.ok) {
    const msg = strategyResult.err instanceof Error ? strategyResult.err.message : String(strategyResult.err);
    console.error("[revenue-engine/implementation] strategy fetch error:", msg);
    return NextResponse.json({ error: `Strategy.md unavailable: ${msg}` }, { status: 500 });
  }
  const strategyMd = strategyResult.value;

  if (entityResult.ok) {
    entityContext = entityResult.value;
  } else {
    const msg = entityResult.err instanceof Error ? entityResult.err.message : String(entityResult.err);
    entityContextReadStatus = "error";
    entityContextError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.warn(
      `[revenue_engine_implementation] correlation_id=${correlationId} entity_context read failed:`,
      msg
    );
  }

  if (relationshipResult.ok) {
    relationshipContext = relationshipResult.value;
  } else {
    const msg = relationshipResult.err instanceof Error ? relationshipResult.err.message : String(relationshipResult.err);
    relationshipContextReadStatus = "error";
    relationshipContextError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.warn(
      `[revenue_engine_implementation] correlation_id=${correlationId} relationship_context read failed:`,
      msg
    );
  }

  const run = await generateImplementation({
    strategyMd,
    signal,
    entityContext,
    relationshipContext,
  });

  // RE-3a: build the final response payload FIRST. Compute the hash
  // exactly once over `responseMarkdown` (the same string that will
  // ship in the response body). Both the audit row and the response
  // reference the same `resultHash`, eliminating any conceptual drift
  // between hash input and response body.
  const responseMarkdown = run.markdown;
  const resultHash = responseMarkdown ? sha16(responseMarkdown) : null;
  const responseMarkdownLength = responseMarkdown ? responseMarkdown.length : 0;

  const responsePayload = {
    markdown: responseMarkdown,
    status: run.status,
    duration_ms: run.duration_ms,
    tokens_in: run.tokens_in,
    tokens_out: run.tokens_out,
    cache_read_tokens: run.cache_read_tokens,
    cache_create_tokens: run.cache_create_tokens,
    result_hash: resultHash,
    correlation_id: correlationId,
  };

  // SO-1: Strategy Oversight Agent Pass 1 runs after a successful
  // Implementation generation, BEFORE the audit insert (Codex
  // tightener — single audit row carries both generation and oversight
  // metadata). Oversight failure is non-blocking: the Implementation
  // route still returns 200 with the brief; the audit row records the
  // oversight outcome. "preventive + detective" framing means a
  // detective-pass failure must not take generation offline.
  const oversightCorrelationId = randomUUID();
  let oversightStatus: OversightRunStatus =
    run.status === "ok" && responseMarkdown && resultHash ? "error" : "skipped";
  let oversightFlagCountHigh = 0;
  let oversightFlagCountMedium = 0;
  let oversightFlagCountLow = 0;
  let oversightFlagIds: string[] = [];
  let oversightDurationMs = 0;
  let oversightTokensIn = 0;
  let oversightTokensOut = 0;
  let oversightCacheRead = 0;
  let oversightCacheCreate = 0;
  let oversightError: string | null = null;
  let oversightValidationReason: string | null = null;
  // BP-5b audit-stamp follow-up: capture what the oversight agent saw
  // of the entity portfolio. Mirrors the BP-5 generator audit shape
  // (entity_context_*) so a reviewer can join the two field families
  // on the same audit row and verify the agent saw the same context
  // the generator did. Codex round-1 (PR #77) non-blocking caveat.
  let oversightEntityRuleApplied = false;
  let oversightEntityBrandCount = 0;
  let oversightEntityPropertyCount = 0;
  let oversightEntityRenderedSponsorshipIds: string[] = [];
  let oversightRelationshipContextEngaged = false;
  let oversightRelationshipPathCount = 0;
  let oversightRelationshipPathIds: string[] = [];
  let oversightRelationshipEdgeIds: string[] = [];
  let oversightRelationshipCapEngaged = false;

  if (run.status === "ok" && responseMarkdown && resultHash) {
    try {
      const oversightRun = await runOversightAgent({
        artifactType: "implementation",
        artifactMarkdown: responseMarkdown,
        strategyMd,
        signal,
        // BP-5b: pass the same entity portfolio the generator saw so
        // the oversight agent grades portfolio references against the
        // same context (not against an out-of-band re-fetch that could
        // drift if the resolver wrote a new sponsorship row between
        // generation and oversight).
        entityContext,
        relationshipContext,
      });
      oversightStatus = oversightRun.status;
      oversightDurationMs = oversightRun.duration_ms;
      oversightTokensIn = oversightRun.tokens_in;
      oversightTokensOut = oversightRun.tokens_out;
      oversightCacheRead = oversightRun.cache_read_tokens;
      oversightCacheCreate = oversightRun.cache_create_tokens;
      oversightValidationReason = oversightRun.validation_reason ?? null;
      // BP-5b: capture even on non-ok paths so audit reflects what the
      // agent attempted to grade against. runOversightAgent stamps
      // these on every return path (timeout/error/parse/validation/ok).
      oversightEntityRuleApplied = oversightRun.entity_context_rule_applied;
      oversightEntityBrandCount = oversightRun.entity_context_brand_count;
      oversightEntityPropertyCount = oversightRun.entity_context_property_count;
      oversightEntityRenderedSponsorshipIds = oversightRun.entity_context_rendered_sponsorship_ids;
      oversightRelationshipContextEngaged = oversightRun.relationship_context_engaged;
      oversightRelationshipPathCount = oversightRun.relationship_context_path_count;
      oversightRelationshipPathIds = oversightRun.relationship_context_path_ids;
      oversightRelationshipEdgeIds = oversightRun.relationship_context_edge_ids;
      oversightRelationshipCapEngaged = oversightRun.relationship_context_cap_engaged;

      if (oversightRun.status === "ok") {
        // Tally severity histogram from the parsed flags before
        // persisting; counts go into audit even for the zero-flag
        // "clean run" case.
        for (const f of oversightRun.flags) {
          if (f.severity === "high") oversightFlagCountHigh++;
          else if (f.severity === "medium") oversightFlagCountMedium++;
          else oversightFlagCountLow++;
        }

        if (oversightRun.flags.length > 0) {
          try {
            const written = await writeOversightFlags({
              itemId,
              sourceArtifact: "implementation",
              sourceCorrelationId: correlationId,
              sourceResultHash: resultHash,
              oversightCorrelationId,
              flags: oversightRun.flags,
            });
            oversightFlagIds = written.flagIds;
          } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            console.warn(
              `[revenue_engine_implementation] correlation_id=${correlationId} oversight store_error:`,
              msg
            );
            oversightStatus = "store_error";
            oversightError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
            // Reset histogram counts; flags didn't actually persist.
            oversightFlagCountHigh = 0;
            oversightFlagCountMedium = 0;
            oversightFlagCountLow = 0;
            oversightFlagIds = [];
          }
        }
      } else if (oversightRun.status === "validation_error" || oversightRun.status === "parse_error") {
        oversightError = oversightValidationReason ?? `oversight ${oversightRun.status}`;
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(
        `[revenue_engine_implementation] correlation_id=${correlationId} oversight unexpected error:`,
        msg
      );
      oversightStatus = "error";
      oversightError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    }
  }

  const oversightFlagCountTotal =
    oversightFlagCountHigh + oversightFlagCountMedium + oversightFlagCountLow;

  console.log(
    `[revenue_engine_implementation] correlation_id=${correlationId} item_id=${itemId} ` +
    `status=${run.status} result_hash=${resultHash ?? "null"} ` +
    `markdown_length=${responseMarkdownLength} ` +
    `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
    `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
    `duration_ms=${run.duration_ms} ` +
    `entity_context_read=${entityContextReadStatus} ` +
    `entity_context_brand_count=${run.entity_context_brand_count} ` +
    `entity_context_property_count=${run.entity_context_property_count} ` +
    `entity_context_rule_applied=${run.entity_context_rule_applied} ` +
    `relationship_context_read=${relationshipContextReadStatus} ` +
    `relationship_context_path_count=${run.relationship_context_path_count} ` +
    `relationship_context_engaged=${run.relationship_context_engaged} ` +
    `oversight_status=${oversightStatus} ` +
    `oversight_correlation_id=${oversightCorrelationId} ` +
    `oversight_flag_count_total=${oversightFlagCountTotal} ` +
    `oversight_flag_count_high=${oversightFlagCountHigh} ` +
    `oversight_flag_count_medium=${oversightFlagCountMedium} ` +
    `oversight_flag_count_low=${oversightFlagCountLow} ` +
    `oversight_duration_ms=${oversightDurationMs}`
  );

  // Audit-log row uses the SAME resultHash as the response payload.
  // No raw markdown content is persisted; length + correlation_id are
  // safe forensics metadata. Codex SO-1 tightener: oversight metadata
  // is stamped onto THIS audit row (not a separate one) so a single
  // audit query reconstructs the full Implementation+oversight event.
  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_implementation",
      tool: "generate_implementation",
      args: {
        correlation_id: correlationId,
        item_id: itemId,
        prospect_linked: signal.accounts.length > 0,
        linked_account_count: signal.accounts.length,
        primary_account: signal.accounts[0]?.canonical_name ?? null,
        status: run.status,
        validation_reason: run.validation_reason ?? null,
        result_markdown_length: responseMarkdownLength,
        duration_ms: run.duration_ms,
        tokens_in: run.tokens_in,
        tokens_out: run.tokens_out,
        cache_read_tokens: run.cache_read_tokens,
        cache_create_tokens: run.cache_create_tokens,
        // BP-5 entity-context provenance. Capture both counts AND the
        // actual brand_ids / property_ids that influenced generation so
        // a reviewer can reconstruct the portfolio context the model
        // saw. Read-status is recorded so a silent fetch failure can't
        // masquerade as "no linked entities."
        entity_context_read_status: entityContextReadStatus,
        entity_context_error: entityContextError,
        entity_context_rule_applied: run.entity_context_rule_applied,
        entity_context_brand_count: run.entity_context_brand_count,
        entity_context_property_count: run.entity_context_property_count,
        entity_context_brand_ids: run.entity_context_brand_ids,
        entity_context_property_ids: run.entity_context_property_ids,
        entity_context_rendered_sponsorship_ids:
          run.entity_context_rendered_sponsorship_ids,
        entity_context_portfolio_entries_rendered:
          run.entity_context_portfolio_entries_rendered,
        entity_context_portfolio_cap_engaged:
          run.entity_context_portfolio_cap_engaged,
        relationship_context_read_status: relationshipContextReadStatus,
        relationship_context_error: relationshipContextError,
        relationship_context_engaged: run.relationship_context_engaged,
        relationship_context_path_count: run.relationship_context_path_count,
        relationship_context_path_ids: run.relationship_context_path_ids,
        relationship_context_edge_ids: run.relationship_context_edge_ids,
        relationship_context_cap_engaged: run.relationship_context_cap_engaged,
        // SO-1 oversight metadata. oversight_source_artifact is fixed
        // at 'implementation' here; SO-2 will stamp the Outreach pass
        // onto the Outreach route's audit row with 'outreach'.
        oversight_source_artifact: "implementation",
        oversight_run_status: oversightStatus,
        oversight_correlation_id: oversightCorrelationId,
        oversight_flag_count_total: oversightFlagCountTotal,
        oversight_flag_count_high: oversightFlagCountHigh,
        oversight_flag_count_medium: oversightFlagCountMedium,
        oversight_flag_count_low: oversightFlagCountLow,
        oversight_flag_ids: oversightFlagIds,
        oversight_duration_ms: oversightDurationMs,
        oversight_tokens_in: oversightTokensIn,
        oversight_tokens_out: oversightTokensOut,
        oversight_cache_read_tokens: oversightCacheRead,
        oversight_cache_create_tokens: oversightCacheCreate,
        oversight_error: oversightError,
        oversight_validation_reason: oversightValidationReason,
        // BP-5b audit-stamp follow-up: the agent's view of entity
        // portfolio. Pair with entity_context_* above to confirm the
        // generator and the agent grounded against the same bytes.
        oversight_entity_context_rule_applied: oversightEntityRuleApplied,
        oversight_entity_context_brand_count: oversightEntityBrandCount,
        oversight_entity_context_property_count: oversightEntityPropertyCount,
        oversight_entity_context_rendered_sponsorship_ids:
          oversightEntityRenderedSponsorshipIds,
        oversight_relationship_context_engaged: oversightRelationshipContextEngaged,
        oversight_relationship_context_path_count: oversightRelationshipPathCount,
        oversight_relationship_context_path_ids: oversightRelationshipPathIds,
        oversight_relationship_context_edge_ids: oversightRelationshipEdgeIds,
        oversight_relationship_context_cap_engaged: oversightRelationshipCapEngaged,
      },
      result_hash: resultHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[revenue_engine_implementation] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_implementation] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }

  return NextResponse.json(responsePayload);
}
