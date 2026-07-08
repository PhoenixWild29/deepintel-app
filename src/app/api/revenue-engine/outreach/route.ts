// POST /api/revenue-engine/outreach
// Body: { item_id, implementation_md, expected_implementation_hash }
//
// Generates the per-prospect Outreach.mds email draft from the
// (already-generated) Implementation.md plus the verbatim Strategy.md
// content. The §3 verbatim system prompt (in src/lib/outreach-generator.ts)
// is the capability-grounding enforcement layer.
//
// RE-3a: the route now requires `expected_implementation_hash` from
// the client (the value Implementation returned in its response). The
// route recomputes the hash over the submitted `implementation_md`
// and rejects mismatches BEFORE the LLM call. Failures cost nothing.
// On success, the route returns its own `result_hash` so Approval and
// any future consumer can chain by construction.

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
import { generateOutreach } from "@/lib/outreach-generator";
import { getCommsHistoryForProspect } from "@/lib/comms-history";
import { getEntityContextForItem, type ItemEntityContext } from "@/lib/entity-context";
import {
  getRelationshipContextForSignal,
  type RelationshipContext,
} from "@/lib/relationship-context";
import { runOversightAgent } from "@/lib/oversight-agent";
import { writeOversightFlags } from "@/lib/oversight-flag-store";
import type { CommsHistorySummary, OversightRunStatus } from "@/types";
import { isSha16, sha16 } from "@/lib/hashes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMPLEMENTATION_MD_MAX_CHARS = 6000;

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  const implementationMd = typeof body?.implementation_md === "string" ? body.implementation_md : "";
  const expectedImplHash =
    typeof body?.expected_implementation_hash === "string" ? body.expected_implementation_hash : "";

  if (!itemId || !UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }
  if (!implementationMd.trim()) {
    return NextResponse.json({ error: "implementation_md required" }, { status: 400 });
  }
  if (implementationMd.length > IMPLEMENTATION_MD_MAX_CHARS) {
    return NextResponse.json(
      { error: `implementation_md too long (max ${IMPLEMENTATION_MD_MAX_CHARS} chars)` },
      { status: 400 }
    );
  }
  if (!isSha16(expectedImplHash)) {
    return NextResponse.json(
      { error: "expected_implementation_hash required (16 hex chars)" },
      { status: 400 }
    );
  }

  // RE-3a chain check: server recomputes the hash over the supplied
  // implementation_md using the SAME helper as the Implementation
  // route. Mismatch = stale or tampered Implementation, fail fast
  // before spending an LLM call. Server-computed hash (NOT the
  // client-supplied value) is what gets persisted.
  const implementationMdHash = sha16(implementationMd);
  if (implementationMdHash !== expectedImplHash.toLowerCase()) {
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} implementation_md hash mismatch ` +
      `expected=${expectedImplHash} computed=${implementationMdHash}`
    );
    return NextResponse.json(
      {
        error: "implementation_md hash mismatch — Implementation result has changed since it was generated",
      },
      { status: 400 }
    );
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
    console.error("[revenue-engine/outreach] hydrate error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  let strategyMd: string;
  try {
    strategyMd = await getStrategyMarkdown();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/outreach] strategy fetch error:", msg);
    return NextResponse.json({ error: `Strategy.md unavailable: ${msg}` }, { status: 500 });
  }

  // CH-3 + BP-5: fetch comms history AND entity portfolio context for
  // this prospect non-blocking, in parallel. If either read errors out,
  // log + audit the failure and proceed with the field set to null —
  // the generator then behaves identically to the pre-feature path for
  // that input. Neither read failure must make Outreach generation
  // unavailable.
  let commsHistory: CommsHistorySummary | null = null;
  let commsHistoryReadStatus: "ok" | "error" = "ok";
  let commsHistoryError: string | null = null;
  let entityContext: ItemEntityContext | null = null;
  let entityContextReadStatus: "ok" | "error" = "ok";
  let entityContextError: string | null = null;
  let relationshipContext: RelationshipContext | null = null;
  let relationshipContextReadStatus: "ok" | "error" = "ok";
  let relationshipContextError: string | null = null;

  const [commsResult, entityResult, relationshipResult] = await Promise.all([
    getCommsHistoryForProspect(itemId).then(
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

  if (commsResult.ok) {
    commsHistory = commsResult.value;
  } else {
    const msg = commsResult.err instanceof Error ? commsResult.err.message : String(commsResult.err);
    commsHistoryReadStatus = "error";
    commsHistoryError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} comms_history read failed:`,
      msg
    );
  }

  if (entityResult.ok) {
    entityContext = entityResult.value;
  } else {
    const msg = entityResult.err instanceof Error ? entityResult.err.message : String(entityResult.err);
    entityContextReadStatus = "error";
    entityContextError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} entity_context read failed:`,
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
      `[revenue_engine_outreach] correlation_id=${correlationId} relationship_context read failed:`,
      msg
    );
  }

  const run = await generateOutreach({
    strategyMd,
    implementationMd,
    signal,
    commsHistory,
    entityContext,
    relationshipContext,
  });

  // RE-3a: build the final response payload first; hash exactly once
  // over `responseMarkdown`. Same value goes to the audit row and the
  // response, identical to the Implementation route.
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
    // Both hashes returned for chain continuity. `result_hash` is the
    // canonical name (matches Implementation's contract); the legacy
    // `outreach_md_hash` is preserved for backward compatibility with
    // any in-flight UI state from before RE-3a.
    result_hash: resultHash,
    outreach_md_hash: resultHash,
    implementation_md_hash: implementationMdHash,
    correlation_id: correlationId,
  };

  // SO-2: Strategy Oversight Agent Pass 2 runs after a successful
  // Outreach generation, BEFORE the audit insert (mirrors SO-1's
  // pattern on the Implementation route — single audit row carries
  // both generation and oversight metadata). Oversight failure is
  // non-blocking: the Outreach route still returns 200 with the
  // draft, the audit row records the oversight outcome.
  //
  // The agent gets the SAME evidence the generator saw — Strategy.md,
  // the prospect signal, the Implementation brief Outreach was
  // grounded in, and the comms history snapshot. This forensic
  // posture means the agent grades the actual generation context,
  // not a stale or different one.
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
  // of the entity portfolio. Mirrors the BP-5 generator audit shape.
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
        artifactType: "outreach",
        artifactMarkdown: responseMarkdown,
        strategyMd,
        signal,
        implementationMd,
        commsHistory,
        // BP-5b: same entity context the generator saw.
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
      // BP-5b: stamps on every return path (timeout/error/parse/ok).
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
        for (const f of oversightRun.flags) {
          if (f.severity === "high") oversightFlagCountHigh++;
          else if (f.severity === "medium") oversightFlagCountMedium++;
          else oversightFlagCountLow++;
        }
        if (oversightRun.flags.length > 0) {
          try {
            const written = await writeOversightFlags({
              itemId,
              sourceArtifact: "outreach",
              sourceCorrelationId: correlationId,
              sourceResultHash: resultHash,
              oversightCorrelationId,
              flags: oversightRun.flags,
            });
            oversightFlagIds = written.flagIds;
          } catch (e: unknown) {
            const msg = e instanceof Error ? e.message : String(e);
            console.warn(
              `[revenue_engine_outreach] correlation_id=${correlationId} oversight store_error:`,
              msg
            );
            oversightStatus = "store_error";
            oversightError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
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
        `[revenue_engine_outreach] correlation_id=${correlationId} oversight unexpected error:`,
        msg
      );
      oversightStatus = "error";
      oversightError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    }
  }

  const oversightFlagCountTotal =
    oversightFlagCountHigh + oversightFlagCountMedium + oversightFlagCountLow;

  console.log(
    `[revenue_engine_outreach] correlation_id=${correlationId} item_id=${itemId} ` +
    `status=${run.status} result_hash=${resultHash ?? "null"} ` +
    `implementation_md_hash=${implementationMdHash} ` +
    `markdown_length=${responseMarkdownLength} ` +
    `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
    `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
    `duration_ms=${run.duration_ms} ` +
    `comms_history_read=${commsHistoryReadStatus} ` +
    `comms_history_count=${commsHistory?.total_count ?? 0} ` +
    `comms_history_entries_used=${run.comms_history_entries_used} ` +
    `comms_history_rule_applied=${run.comms_history_rule_applied} ` +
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

  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_outreach",
      tool: "generate_outreach",
      args: {
        correlation_id: correlationId,
        item_id: itemId,
        implementation_md_hash: implementationMdHash,
        prospect_linked: signal.accounts.length > 0,
        primary_account: signal.accounts[0]?.canonical_name ?? null,
        status: run.status,
        validation_reason: run.validation_reason ?? null,
        result_markdown_length: responseMarkdownLength,
        duration_ms: run.duration_ms,
        tokens_in: run.tokens_in,
        tokens_out: run.tokens_out,
        cache_read_tokens: run.cache_read_tokens,
        cache_create_tokens: run.cache_create_tokens,
        // CH-3 provenance: per Codex tightener, capture both counts
        // AND the actual row IDs / correlation IDs that influenced
        // generation so a reviewer can reconstruct the prior-touch
        // context the model saw. Read-status is recorded so a silent
        // history-read failure can't masquerade as "no prior touches."
        comms_history_read_status: commsHistoryReadStatus,
        comms_history_error: commsHistoryError,
        comms_history_count: commsHistory?.total_count ?? 0,
        comms_history_entries_used: run.comms_history_entries_used,
        comms_history_cap_engaged: commsHistory
          ? commsHistory.total_count > run.comms_history_entries_used
          : false,
        comms_history_rule_applied: run.comms_history_rule_applied,
        comms_history_most_recent_id: run.comms_history_most_recent_id,
        comms_history_entry_ids: run.comms_history_entry_ids,
        comms_history_correlation_ids: run.comms_history_correlation_ids,
        // BP-5 entity-context provenance. Mirror of the CH-3 fields:
        // capture read status + counts + actual brand_ids /
        // property_ids that influenced generation so a reviewer can
        // reconstruct the portfolio context the model saw.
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
        // SO-2 oversight Pass 2 metadata. Same audit row carries
        // generation + comms-history (CH-3) + entity-context (BP-5) +
        // oversight (SO-2).
        oversight_source_artifact: "outreach",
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
        // BP-5b audit-stamp follow-up: pair with entity_context_*
        // above (the generator's view) to confirm both surfaces saw
        // the same bytes.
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
        `[revenue_engine_outreach] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }

  return NextResponse.json(responsePayload);
}
