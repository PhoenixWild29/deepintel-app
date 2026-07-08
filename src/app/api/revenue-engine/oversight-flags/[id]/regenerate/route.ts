// POST /api/revenue-engine/oversight-flags/[id]/regenerate
//
// SO-3b: regenerate the artifact a flag was raised against. The old
// markdown is archived to regenerated_artifacts; the generator
// re-runs; the new artifact gets a fresh oversight pass; the
// triggering flag and its open siblings flip to status='regenerated'.
//
// Body shape branches on the flag's source_artifact:
//   - implementation: { markdown: string }
//   - outreach:       { markdown: string,
//                       implementation_md: string,
//                       expected_implementation_hash: string }
//
// Codex SO-3b plan-only review tighteners (all six applied):
//   1. /resolve type cleanly stays Acknowledge|Escalate; this route
//      is the only place that processes the regenerate verb.
//   2. Outreach branch validates expected_implementation_hash against
//      the original Outreach generation audit row (NOT just sha16 of
//      the supplied implementation_md) — protects against a stale
//      client supplying a different Implementation context.
//   3. Flag-mark is part of endpoint success. If marking the
//      triggering + open-sibling flags as 'regenerated' fails, return
//      500 — the user's panel would otherwise stay inconsistent.
//   4. Idempotency via the unique partial index on
//      regenerated_artifacts(triggering_flag_id). Concurrent second
//      regenerate hits the unique violation and we map to 409 BEFORE
//      burning a duplicate LLM call.
//   5. flag.item_id === null (item was pruned, FK SET NULL fired) →
//      409 before archive/LLM. Regenerate needs an item to hydrate
//      the prospect signal.
//   6. After successful regeneration, archive row is updated with
//      new_correlation_id + new_result_hash for direct lineage
//      (vs reconstructing from audit_log JSON).
//
// Order of operations is strict and fail-closed where it matters:
//   1. Validate inputs (auth, UUID, body shape) — no side effects
//   2. Read flag — 404 / 409 (status, item_id) before any LLM cost
//   3. Hash chain validation — 400 on mismatch
//   4. (Outreach only) Source-audit lookup verifies the original
//      Outreach generation existed AND had this implementation hash
//   5. Hydrate signal/strategy/comms
//   6. Archive original → 409 on unique violation, 500 on other errors
//   7. Re-generate via LLM — 500 if generator errors before any DB
//      mutation beyond the archive
//   8. Compute new result_hash; stamp archive lineage
//   9. Run oversight pass on new artifact (best-effort, non-blocking
//      for the route success per SO-1/SO-2 pattern)
//  10. Persist new oversight flags (store_error semantics from SO-1/2)
//  11. Mark triggering + open siblings as 'regenerated' — 500 if fails
//      because the panel would otherwise be inconsistent
//  12. Insert audit_log row with full lineage
//  13. Return new artifact + lineage IDs

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isSha16, sha16 } from "@/lib/hashes";
import { getStrategyMarkdown } from "@/lib/strategy-md";
import {
  getProspectFullSignal,
  ProspectIneligibleError,
  ProspectNotFoundError,
} from "@/lib/revenue-engine";
import { generateImplementation } from "@/lib/implementation-generator";
import { generateOutreach } from "@/lib/outreach-generator";
import { getCommsHistoryForProspect } from "@/lib/comms-history";
import { getEntityContextForItem, type ItemEntityContext } from "@/lib/entity-context";
import {
  getRelationshipContextForSignal,
  type RelationshipContext,
} from "@/lib/relationship-context";
import { runOversightAgent } from "@/lib/oversight-agent";
import {
  archiveOriginalArtifact,
  markFlagsRegeneratedByOversightCorrelationId,
  updateArchiveLineage,
  writeOversightFlags,
} from "@/lib/oversight-flag-store";
import type {
  CommsHistorySummary,
  OversightFlag,
  OversightRunStatus,
  OversightSourceArtifact,
} from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARTIFACT_MD_MAX_CHARS = 12000;
const IMPLEMENTATION_MD_MAX_CHARS = 6000;

const FULL_FLAG_COLUMNS =
  "id, account_id, item_id, source_artifact, source_correlation_id, source_result_hash, severity, quoted_claim, source_grounded_against, explanation, status, resolved_by_persona_id, resolved_reason, resolved_at, oversight_correlation_id, created_at";

interface RawFlagRow {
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

function rawToFlag(r: RawFlagRow): OversightFlag {
  return {
    ...r,
    resolved_by_persona_id: r.resolved_by_persona_id as OversightFlag["resolved_by_persona_id"],
  };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const regenerationCorrelationId = randomUUID();

  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!id || !UUID_RE.test(id)) {
    return NextResponse.json(
      { error: "flag id required and must be a UUID" },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const markdown = typeof body?.markdown === "string" ? body.markdown : "";

  if (!markdown.trim()) {
    return NextResponse.json({ error: "markdown required" }, { status: 400 });
  }
  if (markdown.length > ARTIFACT_MD_MAX_CHARS) {
    return NextResponse.json(
      { error: `markdown too long (max ${ARTIFACT_MD_MAX_CHARS} chars)` },
      { status: 400 }
    );
  }

  const supa = getServiceClient();

  // 1. Read the flag.
  const { data: flagRow, error: flagErr } = await supa
    .from("oversight_flags")
    .select(FULL_FLAG_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (flagErr) {
    console.error(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} flag fetch error:`,
      flagErr.message
    );
    return NextResponse.json({ error: flagErr.message }, { status: 500 });
  }
  if (!flagRow) {
    return NextResponse.json({ error: "flag not found", flag_id: id }, { status: 404 });
  }
  const flag = rawToFlag(flagRow as RawFlagRow);

  // Status gate: only 'open' flags can be regenerated. 409 with
  // current state so the UI can refetch and surface the conflict.
  if (flag.status !== "open") {
    return NextResponse.json(
      {
        error: "flag is not open",
        flag_id: id,
        current_status: flag.status,
        resolved_by_persona_id: flag.resolved_by_persona_id,
        resolved_at: flag.resolved_at,
      },
      { status: 409 }
    );
  }

  // Codex SO-3b tightener #5: flag.item_id can be null (FK SET NULL).
  // Regenerate needs an item to hydrate signal — fail explicitly with
  // 409 before archive/LLM.
  if (!flag.item_id) {
    return NextResponse.json(
      { error: "source item unavailable; cannot regenerate this artifact", flag_id: id },
      { status: 409 }
    );
  }

  // 2. Validate sha16(markdown) === flag.source_result_hash.
  const computedHash = sha16(markdown);
  if (computedHash !== flag.source_result_hash.toLowerCase()) {
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} ` +
      `markdown hash mismatch — flag.source_result_hash=${flag.source_result_hash} computed=${computedHash}`
    );
    return NextResponse.json(
      { error: "markdown hash mismatch — content does not match the flag's source_result_hash" },
      { status: 400 }
    );
  }

  // 3. Branch validations on source_artifact.
  let implementationMdForOutreach = "";
  let expectedImplHashForOutreach = "";
  if (flag.source_artifact === "outreach") {
    implementationMdForOutreach =
      typeof body?.implementation_md === "string" ? body.implementation_md : "";
    expectedImplHashForOutreach =
      typeof body?.expected_implementation_hash === "string"
        ? body.expected_implementation_hash
        : "";

    if (!implementationMdForOutreach.trim()) {
      return NextResponse.json(
        { error: "implementation_md required for outreach regenerate" },
        { status: 400 }
      );
    }
    if (implementationMdForOutreach.length > IMPLEMENTATION_MD_MAX_CHARS) {
      return NextResponse.json(
        { error: `implementation_md too long (max ${IMPLEMENTATION_MD_MAX_CHARS} chars)` },
        { status: 400 }
      );
    }
    if (!isSha16(expectedImplHashForOutreach)) {
      return NextResponse.json(
        { error: "expected_implementation_hash required (16 hex chars)" },
        { status: 400 }
      );
    }
    const computedImplHash = sha16(implementationMdForOutreach);
    if (computedImplHash !== expectedImplHashForOutreach.toLowerCase()) {
      return NextResponse.json(
        { error: "implementation_md hash mismatch — content does not match expected_implementation_hash" },
        { status: 400 }
      );
    }

    // Codex SO-3b tightener #2: verify the supplied
    // expected_implementation_hash matches the Implementation hash
    // recorded on the original Outreach generation audit row. Without
    // this, a stale client could supply a different Implementation
    // and a matching hash, regenerating Outreach against a different
    // context than the flag was raised against.
    const { data: sourceAudit, error: sourceAuditErr } = await supa
      .from("audit_log")
      .select("result_hash, args")
      .eq("agent_id", "revenue_engine_outreach")
      .filter("args->>correlation_id", "eq", flag.source_correlation_id)
      .limit(1)
      .maybeSingle();
    if (sourceAuditErr) {
      console.error(
        `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} ` +
        `source audit lookup error:`,
        sourceAuditErr.message
      );
      return NextResponse.json({ error: sourceAuditErr.message }, { status: 500 });
    }
    if (!sourceAudit) {
      return NextResponse.json(
        { error: "source Outreach generation audit row not found", flag_id: id },
        { status: 409 }
      );
    }
    const auditArgs = (sourceAudit.args as Record<string, unknown> | null) ?? {};
    if (sourceAudit.result_hash !== flag.source_result_hash) {
      return NextResponse.json(
        { error: "source Outreach audit row's result_hash does not match the flag" },
        { status: 409 }
      );
    }
    const auditImplHash =
      typeof auditArgs.implementation_md_hash === "string"
        ? auditArgs.implementation_md_hash
        : "";
    if (auditImplHash !== expectedImplHashForOutreach.toLowerCase()) {
      return NextResponse.json(
        {
          error: "expected_implementation_hash does not match the Implementation hash recorded on the original Outreach generation",
        },
        { status: 400 }
      );
    }
  }

  // 4. Hydrate prospect signal + Strategy.md (+ comms history for outreach).
  let signal;
  try {
    signal = await getProspectFullSignal(flag.item_id);
  } catch (e: unknown) {
    if (e instanceof ProspectNotFoundError) {
      return NextResponse.json({ error: e.message }, { status: 404 });
    }
    if (e instanceof ProspectIneligibleError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} hydrate error:`,
      msg
    );
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  let strategyMd: string;
  try {
    strategyMd = await getStrategyMarkdown();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} strategy fetch error:`,
      msg
    );
    return NextResponse.json({ error: `Strategy.md unavailable: ${msg}` }, { status: 500 });
  }

  let commsHistory: CommsHistorySummary | null = null;
  let commsHistoryReadStatus: "ok" | "error" = "ok";
  let commsHistoryError: string | null = null;
  if (flag.source_artifact === "outreach") {
    try {
      commsHistory = await getCommsHistoryForProspect(flag.item_id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      commsHistoryReadStatus = "error";
      commsHistoryError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
      console.warn(
        `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} comms_history read failed:`,
        msg
      );
    }
  }

  // BP-5: fetch entity portfolio context for the prospect non-blocking.
  // Applies to BOTH implementation and outreach regenerations (mirrors
  // the original generation paths). Read failure is non-blocking; the
  // generator falls through with entityContext=null.
  let entityContext: ItemEntityContext | null = null;
  let entityContextReadStatus: "ok" | "error" = "ok";
  let entityContextError: string | null = null;
  try {
    entityContext = await getEntityContextForItem(flag.item_id);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    entityContextReadStatus = "error";
    entityContextError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} entity_context read failed:`,
      msg
    );
  }

  // P6-7: fetch reviewed relationship context for the same prospect.
  // As with entity context, read failure is non-blocking and the
  // generator/oversight prompts omit the block entirely.
  let relationshipContext: RelationshipContext | null = null;
  let relationshipContextReadStatus: "ok" | "error" = "ok";
  let relationshipContextError: string | null = null;
  try {
    relationshipContext = await getRelationshipContextForSignal(signal);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    relationshipContextReadStatus = "error";
    relationshipContextError = msg.length > 240 ? msg.slice(0, 240) + "â€¦" : msg;
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} relationship_context read failed:`,
      msg
    );
  }

  // 5. Archive the original. Idempotency boundary: the unique partial
  //    index on regenerated_artifacts(triggering_flag_id) makes a
  //    concurrent second regenerate fail with a unique violation.
  const archiveResult = await archiveOriginalArtifact(
    {
      itemId: flag.item_id,
      sourceArtifact: flag.source_artifact,
      sourceCorrelationId: flag.source_correlation_id,
      sourceResultHash: flag.source_result_hash,
      markdown,
      triggeringFlagId: flag.id,
      regeneratedByPersonaId: session,
      regenerationCorrelationId,
    },
    supa
  ).catch((e: unknown): { ok: false; throwMsg: string } => ({
    ok: false,
    throwMsg: e instanceof Error ? e.message : String(e),
  }));

  if ("throwMsg" in archiveResult) {
    console.error(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} archive error:`,
      archiveResult.throwMsg
    );
    return NextResponse.json({ error: archiveResult.throwMsg }, { status: 500 });
  }
  if (!archiveResult.ok) {
    // already_regenerated — concurrent regenerate already claimed
    // this triggering_flag_id. 409 with the conflict.
    return NextResponse.json(
      {
        error: "regeneration already in progress or completed for this flag",
        flag_id: id,
      },
      { status: 409 }
    );
  }
  const archiveId = archiveResult.archiveId;

  // 6. Re-generate via LLM.
  const newCorrelationId = randomUUID();
  let newMarkdown: string | null = null;
  let newResultHash: string | null = null;
  let generationStatus: string = "error";
  let generationDurationMs = 0;
  let generationTokensIn = 0;
  let generationTokensOut = 0;
  let generationCacheRead = 0;
  let generationCacheCreate = 0;
  let generationValidationReason: string | null = null;
  let implementationMdHashForResponse: string | null = null;

  // BP-5 round-2 blocker #2: entity-context provenance lives on the
  // GENERATOR result (renderEntityContextBlock counts, not raw fetch
  // counts). The audit row must reflect what the model actually saw
  // after the prompt rendered + capped, otherwise a truncated render
  // would log inflated brand/property counts. Stamp these from the
  // generator-result fields below.
  let generationEntityRuleApplied = false;
  let generationEntityBrandCount = 0;
  let generationEntityPropertyCount = 0;
  let generationEntityBrandIds: string[] = [];
  let generationEntityPropertyIds: string[] = [];
  let generationEntityRenderedSponsorshipIds: string[] = [];
  let generationEntityPortfolioEntriesRendered = 0;
  let generationEntityPortfolioCapEngaged = false;
  let generationRelationshipContextEngaged = false;
  let generationRelationshipPathCount = 0;
  let generationRelationshipPathIds: string[] = [];
  let generationRelationshipEdgeIds: string[] = [];
  let generationRelationshipCapEngaged = false;

  try {
    if (flag.source_artifact === "implementation") {
      const implRun = await generateImplementation({
        strategyMd,
        signal,
        entityContext,
        relationshipContext,
      });
      generationStatus = implRun.status;
      generationDurationMs = implRun.duration_ms;
      generationTokensIn = implRun.tokens_in;
      generationTokensOut = implRun.tokens_out;
      generationCacheRead = implRun.cache_read_tokens;
      generationCacheCreate = implRun.cache_create_tokens;
      generationValidationReason = implRun.validation_reason ?? null;
      newMarkdown = implRun.markdown;
      generationEntityRuleApplied = implRun.entity_context_rule_applied;
      generationEntityBrandCount = implRun.entity_context_brand_count;
      generationEntityPropertyCount = implRun.entity_context_property_count;
      generationEntityBrandIds = implRun.entity_context_brand_ids;
      generationEntityPropertyIds = implRun.entity_context_property_ids;
      generationEntityRenderedSponsorshipIds = implRun.entity_context_rendered_sponsorship_ids;
      generationEntityPortfolioEntriesRendered = implRun.entity_context_portfolio_entries_rendered;
      generationEntityPortfolioCapEngaged = implRun.entity_context_portfolio_cap_engaged;
      generationRelationshipContextEngaged = implRun.relationship_context_engaged;
      generationRelationshipPathCount = implRun.relationship_context_path_count;
      generationRelationshipPathIds = implRun.relationship_context_path_ids;
      generationRelationshipEdgeIds = implRun.relationship_context_edge_ids;
      generationRelationshipCapEngaged = implRun.relationship_context_cap_engaged;
    } else {
      const outRun = await generateOutreach({
        strategyMd,
        implementationMd: implementationMdForOutreach,
        signal,
        commsHistory,
        entityContext,
        relationshipContext,
      });
      generationStatus = outRun.status;
      generationDurationMs = outRun.duration_ms;
      generationTokensIn = outRun.tokens_in;
      generationTokensOut = outRun.tokens_out;
      generationCacheRead = outRun.cache_read_tokens;
      generationCacheCreate = outRun.cache_create_tokens;
      generationValidationReason = outRun.validation_reason ?? null;
      newMarkdown = outRun.markdown;
      implementationMdHashForResponse = expectedImplHashForOutreach.toLowerCase();
      generationEntityRuleApplied = outRun.entity_context_rule_applied;
      generationEntityBrandCount = outRun.entity_context_brand_count;
      generationEntityPropertyCount = outRun.entity_context_property_count;
      generationEntityBrandIds = outRun.entity_context_brand_ids;
      generationEntityPropertyIds = outRun.entity_context_property_ids;
      generationEntityRenderedSponsorshipIds = outRun.entity_context_rendered_sponsorship_ids;
      generationEntityPortfolioEntriesRendered = outRun.entity_context_portfolio_entries_rendered;
      generationEntityPortfolioCapEngaged = outRun.entity_context_portfolio_cap_engaged;
      generationRelationshipContextEngaged = outRun.relationship_context_engaged;
      generationRelationshipPathCount = outRun.relationship_context_path_count;
      generationRelationshipPathIds = outRun.relationship_context_path_ids;
      generationRelationshipEdgeIds = outRun.relationship_context_edge_ids;
      generationRelationshipCapEngaged = outRun.relationship_context_cap_engaged;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} generator threw:`,
      msg
    );
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  if (generationStatus !== "ok" || !newMarkdown) {
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} ` +
      `generation status=${generationStatus} validation_reason=${generationValidationReason}`
    );
    return NextResponse.json(
      {
        error: `regeneration failed (${generationStatus})`,
        validation_reason: generationValidationReason,
        flag_id: id,
        archived_artifact_id: archiveId,
      },
      { status: 500 }
    );
  }

  newResultHash = sha16(newMarkdown);

  // 7. Stamp the new lineage onto the archive row. Failure here is
  // logged but doesn't abort — audit_log still carries the lineage.
  try {
    await updateArchiveLineage(archiveId, { newCorrelationId, newResultHash }, supa);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} archive lineage stamp failed:`,
      msg
    );
  }

  // 8. Run oversight pass on the new artifact (Pass 1 for impl,
  //    Pass 2 for outreach). Same control flow as Implementation/
  //    Outreach routes — non-blocking on agent failure, store_error
  //    semantics from SO-1/SO-2 if persistence fails.
  const oversightCorrelationId = randomUUID();
  let oversightStatus: OversightRunStatus = "error";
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
  // BP-5b audit-stamp follow-up: capture what the post-regen oversight
  // agent saw of the entity portfolio.
  let oversightEntityRuleApplied = false;
  let oversightEntityBrandCount = 0;
  let oversightEntityPropertyCount = 0;
  let oversightEntityRenderedSponsorshipIds: string[] = [];
  let oversightRelationshipContextEngaged = false;
  let oversightRelationshipPathCount = 0;
  let oversightRelationshipPathIds: string[] = [];
  let oversightRelationshipEdgeIds: string[] = [];
  let oversightRelationshipCapEngaged = false;

  try {
    const oversightRun = await runOversightAgent({
      artifactType: flag.source_artifact,
      artifactMarkdown: newMarkdown,
      strategyMd,
      signal,
      implementationMd: flag.source_artifact === "outreach" ? implementationMdForOutreach : undefined,
      commsHistory: flag.source_artifact === "outreach" ? commsHistory : undefined,
      // BP-5b: pass entity context (already fetched at the top of the
      // regenerate flow for the generator call) so the post-regen
      // oversight pass grades against the same portfolio.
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
            itemId: flag.item_id,
            sourceArtifact: flag.source_artifact,
            sourceCorrelationId: newCorrelationId,
            sourceResultHash: newResultHash,
            oversightCorrelationId,
            flags: oversightRun.flags,
          });
          oversightFlagIds = written.flagIds;
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(
            `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} oversight store_error:`,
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
    } else if (
      oversightRun.status === "validation_error" ||
      oversightRun.status === "parse_error"
    ) {
      oversightError = oversightValidationReason ?? `oversight ${oversightRun.status}`;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} oversight unexpected error:`,
      msg
    );
    oversightStatus = "error";
    oversightError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
  }

  const oversightFlagCountTotal =
    oversightFlagCountHigh + oversightFlagCountMedium + oversightFlagCountLow;

  // 9. Codex SO-3b tightener #3: marking triggering + open siblings
  //    as 'regenerated' is REQUIRED for endpoint success. If the
  //    UPDATE errors, return 500 — otherwise the panel and the
  //    approval gate would be inconsistent with the new artifact.
  let flagsMarked: { flagIds: string[]; count: number };
  try {
    flagsMarked = await markFlagsRegeneratedByOversightCorrelationId(
      flag.oversight_correlation_id,
      session,
      supa
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} flag-mark error:`,
      msg
    );
    return NextResponse.json(
      {
        error: "regeneration succeeded but flag-mark failed; please retry",
        flag_id: id,
        archived_artifact_id: archiveId,
        new_correlation_id: newCorrelationId,
      },
      { status: 500 }
    );
  }

  // 10. Audit row.
  console.log(
    `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} ` +
    `flag_id=${flag.id} source_artifact=${flag.source_artifact} ` +
    `archive_id=${archiveId} new_correlation_id=${newCorrelationId} ` +
    `new_result_hash=${newResultHash} ` +
    `flags_marked=${flagsMarked.count} ` +
    `generation_status=${generationStatus} ` +
    `oversight_status=${oversightStatus} ` +
    `oversight_flag_count_total=${oversightFlagCountTotal}`
  );

  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_oversight_regenerate",
      tool: "regenerate_artifact",
      args: {
        correlation_id: regenerationCorrelationId,
        flag_id: flag.id,
        item_id: flag.item_id,
        account_id: flag.account_id,
        source_artifact: flag.source_artifact,
        source_correlation_id: flag.source_correlation_id,
        source_result_hash: flag.source_result_hash,
        archived_artifact_id: archiveId,
        new_correlation_id: newCorrelationId,
        new_result_hash: newResultHash,
        new_implementation_md_hash: implementationMdHashForResponse,
        regenerated_by_persona_id: session,
        flags_marked_regenerated_count: flagsMarked.count,
        flags_marked_regenerated_ids: flagsMarked.flagIds,
        old_oversight_correlation_id: flag.oversight_correlation_id,
        // Generation telemetry on the NEW artifact.
        generation_status: generationStatus,
        generation_validation_reason: generationValidationReason,
        generation_duration_ms: generationDurationMs,
        generation_tokens_in: generationTokensIn,
        generation_tokens_out: generationTokensOut,
        generation_cache_read_tokens: generationCacheRead,
        generation_cache_create_tokens: generationCacheCreate,
        // Oversight telemetry on the NEW artifact (mirrors SO-1/SO-2).
        oversight_source_artifact: flag.source_artifact,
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
        // BP-5b audit-stamp follow-up: post-regen oversight's view of
        // entity portfolio. Pair with entity_context_* above (the
        // regenerator's view) to verify the two surfaces agreed.
        oversight_entity_context_rule_applied: oversightEntityRuleApplied,
        oversight_entity_context_brand_count: oversightEntityBrandCount,
        oversight_entity_context_property_count: oversightEntityPropertyCount,
        oversight_entity_context_rendered_sponsorship_ids:
          oversightEntityRenderedSponsorshipIds,
        // CH-3 comms-history provenance for outreach branch only.
        comms_history_read_status:
          flag.source_artifact === "outreach" ? commsHistoryReadStatus : null,
        comms_history_error:
          flag.source_artifact === "outreach" ? commsHistoryError : null,
        comms_history_count:
          flag.source_artifact === "outreach" ? commsHistory?.total_count ?? 0 : null,
        // BP-5 entity-context provenance. Applies to both
        // implementation and outreach regenerations. Round-2 blocker
        // #2: these fields come from the GENERATOR result
        // (renderEntityContextBlock counts), not raw entityContext —
        // so the audit reflects what the model actually saw after the
        // prompt rendered + capped, not what was fetched pre-render.
        entity_context_read_status: entityContextReadStatus,
        entity_context_error: entityContextError,
        entity_context_rule_applied: generationEntityRuleApplied,
        entity_context_brand_count: generationEntityBrandCount,
        entity_context_property_count: generationEntityPropertyCount,
        entity_context_brand_ids: generationEntityBrandIds,
        entity_context_property_ids: generationEntityPropertyIds,
        entity_context_rendered_sponsorship_ids:
          generationEntityRenderedSponsorshipIds,
        entity_context_portfolio_entries_rendered:
          generationEntityPortfolioEntriesRendered,
        entity_context_portfolio_cap_engaged: generationEntityPortfolioCapEngaged,
        // P6-7 relationship-context provenance. These fields come from
        // the generator/oversight render results so they reflect exactly
        // what was passed to the model after filtering and caps.
        relationship_context_read_status: relationshipContextReadStatus,
        relationship_context_error: relationshipContextError,
        relationship_context_engaged: generationRelationshipContextEngaged,
        relationship_context_path_count: generationRelationshipPathCount,
        relationship_context_path_ids: generationRelationshipPathIds,
        relationship_context_edge_ids: generationRelationshipEdgeIds,
        relationship_context_cap_engaged: generationRelationshipCapEngaged,
        oversight_relationship_context_engaged: oversightRelationshipContextEngaged,
        oversight_relationship_context_path_count: oversightRelationshipPathCount,
        oversight_relationship_context_path_ids: oversightRelationshipPathIds,
        oversight_relationship_context_edge_ids: oversightRelationshipEdgeIds,
        oversight_relationship_context_cap_engaged: oversightRelationshipCapEngaged,
      },
      result_hash: newResultHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_oversight_regenerate] correlation_id=${regenerationCorrelationId} audit_log insert threw:`,
      msg
    );
  }

  return NextResponse.json({
    ok: true,
    regeneration_correlation_id: regenerationCorrelationId,
    archived_artifact_id: archiveId,
    flags_marked_regenerated: flagsMarked.count,
    flags_marked_regenerated_ids: flagsMarked.flagIds,
    new_artifact: {
      source_artifact: flag.source_artifact,
      markdown: newMarkdown,
      status: generationStatus,
      duration_ms: generationDurationMs,
      tokens_in: generationTokensIn,
      tokens_out: generationTokensOut,
      cache_read_tokens: generationCacheRead,
      cache_create_tokens: generationCacheCreate,
      result_hash: newResultHash,
      correlation_id: newCorrelationId,
      ...(flag.source_artifact === "outreach"
        ? { implementation_md_hash: implementationMdHashForResponse }
        : {}),
      oversight: {
        status: oversightStatus,
        correlation_id: oversightCorrelationId,
        flag_count_total: oversightFlagCountTotal,
        flag_count_high: oversightFlagCountHigh,
        flag_count_medium: oversightFlagCountMedium,
        flag_count_low: oversightFlagCountLow,
        flag_ids: oversightFlagIds,
        duration_ms: oversightDurationMs,
        tokens_in: oversightTokensIn,
        tokens_out: oversightTokensOut,
        cache_read_tokens: oversightCacheRead,
        cache_create_tokens: oversightCacheCreate,
        error: oversightError,
        validation_reason: oversightValidationReason,
      },
    },
  });
}
