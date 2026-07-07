// POST /api/revenue-engine/oversight-flags/[id]/resolve
//
// SO-3a: resolve an open oversight flag via Acknowledge or Escalate.
// Regenerate is intentionally NOT in scope for SO-3a — it ships in
// SO-3b along with the artifact archive table and the Implementation→
// Outreach cascade. A Regenerate POST here is rejected with 400 so a
// stale UI placeholder click can't accidentally land a partial flow.
//
// Body: { action: "acknowledge" | "escalate", reason?: string }
//
// Acknowledge requires non-empty reason per Spec_Order_2 §5: "Empty
// acknowledgments are not allowed; the Reviewer is recording why
// they accepted the flag."
//
// Escalate reason is optional. Spec doesn't require it.
//
// Idempotency: the UPDATE has WHERE status='open' so a double-click
// or a concurrent reviewer can't overwrite resolved_by/_at/_reason.
// Already-resolved → 409 with the current flag state. Missing → 404.

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { resolveOversightFlag } from "@/lib/oversight-flag-store";
import type { OversightFlagResolveAction } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASON_MAX = 1000;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const correlationId = randomUUID();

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
  const rawAction = typeof body?.action === "string" ? body.action : "";
  const rawReason = typeof body?.reason === "string" ? body.reason : null;

  if (rawAction !== "acknowledge" && rawAction !== "escalate") {
    if (rawAction === "regenerate") {
      return NextResponse.json(
        { error: "Use POST /api/revenue-engine/oversight-flags/[id]/regenerate to regenerate artifacts" },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { error: "action must be 'acknowledge' or 'escalate'" },
      { status: 400 }
    );
  }
  const action = rawAction as OversightFlagResolveAction;

  const trimmedReason = rawReason ? rawReason.trim() : "";

  // Acknowledge requires a non-empty reason — spec §5 hard rule.
  if (action === "acknowledge" && trimmedReason.length === 0) {
    return NextResponse.json(
      { error: "Acknowledge requires a reason" },
      { status: 400 }
    );
  }

  // Reason is optional for Escalate; clip both to the same cap.
  if (trimmedReason.length > REASON_MAX) {
    return NextResponse.json(
      { error: `reason too long (max ${REASON_MAX} chars)` },
      { status: 400 }
    );
  }

  let result;
  try {
    result = await resolveOversightFlag({
      flagId: id,
      action,
      reason: trimmedReason.length > 0 ? trimmedReason : null,
      resolvedByPersonaId: session,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_oversight_resolve] correlation_id=${correlationId} flag_id=${id} action=${action} error:`,
      msg
    );
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  if (!result.ok) {
    if (result.conflict === "not_found") {
      return NextResponse.json(
        { error: "flag not found", flag_id: id },
        { status: 404 }
      );
    }
    // already_resolved
    return NextResponse.json(
      {
        error: "flag is already resolved",
        flag_id: id,
        current_status: result.current.status,
        resolved_by_persona_id: result.current.resolved_by_persona_id,
        resolved_at: result.current.resolved_at,
      },
      { status: 409 }
    );
  }

  // Success — log + audit. The audit row's result_hash chains to the
  // flag's source_result_hash (per Codex SO-3a tightener), giving a
  // single forensic trail: Implementation/Outreach generation
  // result_hash → oversight_flags.source_result_hash → resolution
  // audit_log.result_hash.
  const flag = result.flag;

  console.log(
    `[revenue_engine_oversight_resolve] correlation_id=${correlationId} ` +
    `flag_id=${flag.id} action=${action} resolved_status=${flag.status} ` +
    `resolved_by=${flag.resolved_by_persona_id} severity=${flag.severity} ` +
    `source_artifact=${flag.source_artifact} ` +
    `source_correlation_id=${flag.source_correlation_id} ` +
    `oversight_correlation_id=${flag.oversight_correlation_id}`
  );

  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_oversight_resolution",
      tool: "resolve_oversight_flag",
      args: {
        correlation_id: correlationId,
        flag_id: flag.id,
        action,
        resolved_status: flag.status,
        reason: flag.resolved_reason,
        resolved_by_persona_id: flag.resolved_by_persona_id,
        source_artifact: flag.source_artifact,
        source_correlation_id: flag.source_correlation_id,
        source_result_hash: flag.source_result_hash,
        oversight_correlation_id: flag.oversight_correlation_id,
        severity: flag.severity,
        item_id: flag.item_id,
        account_id: flag.account_id,
      },
      result_hash: flag.source_result_hash,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[revenue_engine_oversight_resolve] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_oversight_resolve] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    flag,
  });
}
