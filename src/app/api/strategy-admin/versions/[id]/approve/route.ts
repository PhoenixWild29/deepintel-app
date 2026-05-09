// POST /api/strategy-admin/versions/[id]/approve
//
// SD-3: Reviewer-only endpoint that promotes a draft (or re-canonicals
// an archived version) by calling the approve_strategy_version()
// plpgsql function from migration 0016. The function archives the
// prior canonical and approves the target inside one transaction so
// the unique partial index on status='approved' is never violated.
//
// Auth + role:
//   - getSessionPersona() -> 401 if not signed in
//   - isStrategyReviewer(persona) -> 403 (reviewers only; admins
//     submit drafts but only reviewers approve)
//
// Body: { version_number: "vMAJOR.MINOR", approval_notes?: string }
//
// Audit policy (Codex SD-3 #3): every AUTHENTICATED approve attempt
// writes one audit_log row, including pre-RPC validation failures
// (bad uuid, bad version_number, missing target, status conflicts,
// etc.). Unauthenticated requests are NOT audited from this route
// because middleware (src/middleware.ts) already 401s any
// unauthenticated /api/* request before the route handler runs —
// the if (!persona) branch below is defense-in-depth and will only
// fire on edge cases like a corrupt session. Auditing it would add
// no operational value (bot probes are blocked at the network
// layer, not here) and would only flood the table with
// session-shape garbage. All other paths run through writeAudit()
// before returning.
//
// result_hash (Codex SD-3 #4): always null for approval rows.
// approval is a state transition, not a hashed-artifact creation —
// the target_id already lives in args.target_version_id, so storing
// it again in result_hash would only weaken the chain-of-custody
// convention used by SD-2 / RE-3 / SO-3b rows.
//
// Postgres error code mapping (Codex SD-3 #5 + #6): the store helper
// throws StrategyVersionsRpcError preserving error.code from
// supabase-js. The route checks .code === "23505" (unique violation,
// e.g. duplicate version_number) and maps that to 409. No substring
// matching — the previous truncated-message scan was fragile.

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyReviewer } from "@/lib/strategy-roles";
import {
  approveStrategyVersion,
  getCurrentApprovedVersion,
  getStrategyVersionById,
  StrategyVersionsRpcError,
} from "@/lib/strategy-versions-store";
import type { PersonaId, StrategyVersion } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VERSION_NUMBER_RE = /^v[0-9]+\.[0-9]+$/;
const APPROVAL_NOTES_MAX = 2000;

type ApproveOutcome =
  | "ok"
  | "unauthorized"
  | "not_reviewer"
  | "bad_uuid"
  | "bad_version_number"
  | "bad_notes"
  | "target_read_failed"
  | "target_not_found"
  | "target_already_approved"
  | "target_unexpected_status"
  | "prior_canonical_read_failed"
  | "rpc_unique_violation"
  | "rpc_failed";

interface AuditCtx {
  correlationId: string;
  persona: PersonaId | null;
  targetId: string | null;
  versionNumber: string | null;
  approvalNotesLength: number;
  priorCanonicalId: string | null;
  priorCanonicalVersionNumber: string | null;
  targetPriorStatus: string | null;
}

async function writeAudit(
  outcome: ApproveOutcome,
  ctx: AuditCtx,
  errorDetail: string | null
): Promise<void> {
  // Best-effort. Never blocks the response; warns on failure so the
  // hole shows up in logs even if the audit row didn't land.
  const supa = getServiceClient();
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "strategy_dev_agent",
      tool: "approve_strategy_version",
      args: {
        correlation_id: ctx.correlationId,
        approver_persona_id: ctx.persona,
        target_version_id: ctx.targetId,
        target_prior_status: ctx.targetPriorStatus,
        version_number: ctx.versionNumber,
        approval_notes_length: ctx.approvalNotesLength,
        prior_canonical_id: ctx.priorCanonicalId,
        prior_canonical_version_number: ctx.priorCanonicalVersionNumber,
        outcome,
        error_detail: errorDetail,
      },
      // Codex SD-3 #4: state-transition rows leave result_hash null.
      result_hash: null,
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[strategy_admin_approve] correlation_id=${ctx.correlationId} audit insert returned error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[strategy_admin_approve] correlation_id=${ctx.correlationId} audit insert threw:`,
      msg
    );
  }
}

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const correlationId = randomUUID();

  // Auth-layer rejection — not audited. Middleware-equivalent gate.
  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const audit: AuditCtx = {
    correlationId,
    persona,
    targetId: null,
    versionNumber: null,
    approvalNotesLength: 0,
    priorCanonicalId: null,
    priorCanonicalVersionNumber: null,
    targetPriorStatus: null,
  };

  if (!isStrategyReviewer(persona)) {
    await writeAudit("not_reviewer", audit, null);
    return NextResponse.json(
      { error: "reviewer role required" },
      { status: 403 }
    );
  }

  const { id: targetId } = await ctx.params;
  audit.targetId = targetId;
  if (!UUID_RE.test(targetId)) {
    await writeAudit("bad_uuid", audit, null);
    return NextResponse.json(
      { error: "id must be a uuid" },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const versionNumberRaw = body?.version_number;
  const notesRaw = body?.approval_notes;

  if (typeof versionNumberRaw !== "string") {
    await writeAudit("bad_version_number", audit, "not a string");
    return NextResponse.json(
      { error: "version_number must be a string" },
      { status: 400 }
    );
  }
  const versionNumber = versionNumberRaw.trim();
  audit.versionNumber = versionNumber;
  if (!VERSION_NUMBER_RE.test(versionNumber)) {
    await writeAudit("bad_version_number", audit, "regex mismatch");
    return NextResponse.json(
      { error: "version_number must match vMAJOR.MINOR (e.g. v0.2)" },
      { status: 400 }
    );
  }

  let approvalNotes: string | null = null;
  if (notesRaw !== undefined && notesRaw !== null && notesRaw !== "") {
    if (typeof notesRaw !== "string") {
      await writeAudit("bad_notes", audit, "not a string");
      return NextResponse.json(
        { error: "approval_notes must be a string" },
        { status: 400 }
      );
    }
    const notesTrim = notesRaw.trim();
    if (notesTrim.length > APPROVAL_NOTES_MAX) {
      await writeAudit("bad_notes", audit, `length ${notesTrim.length}`);
      return NextResponse.json(
        {
          error: `approval_notes exceeds ${APPROVAL_NOTES_MAX} chars`,
        },
        { status: 400 }
      );
    }
    if (notesTrim.length > 0) {
      approvalNotes = notesTrim;
      audit.approvalNotesLength = notesTrim.length;
    }
  }

  // Pre-flight reads so we can give clean 404/409 responses before
  // hitting the RPC (which would surface a less-friendly DB error
  // string), and so the audit row can stamp the prior canonical id.
  let target: StrategyVersion | null;
  try {
    target = await getStrategyVersionById(targetId);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    await writeAudit("target_read_failed", audit, msg);
    return NextResponse.json(
      { error: `target read failed: ${msg}` },
      { status: 500 }
    );
  }
  if (!target) {
    await writeAudit("target_not_found", audit, null);
    return NextResponse.json(
      { error: "target version not found" },
      { status: 404 }
    );
  }
  audit.targetPriorStatus = target.status;
  if (target.status === "approved") {
    await writeAudit("target_already_approved", audit, null);
    return NextResponse.json(
      { error: "target is already the current canonical" },
      { status: 409 }
    );
  }
  if (target.status !== "draft" && target.status !== "archived") {
    await writeAudit("target_unexpected_status", audit, target.status);
    return NextResponse.json(
      { error: `target has unexpected status ${target.status}` },
      { status: 409 }
    );
  }

  let priorApproved;
  try {
    priorApproved = await getCurrentApprovedVersion();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    await writeAudit("prior_canonical_read_failed", audit, msg);
    return NextResponse.json(
      { error: `prior canonical read failed: ${msg}` },
      { status: 500 }
    );
  }
  audit.priorCanonicalId = priorApproved?.id ?? null;
  audit.priorCanonicalVersionNumber = priorApproved?.version_number ?? null;

  try {
    await approveStrategyVersion({
      targetId,
      versionNumber,
      approverPersonaId: persona,
      approvalNotes,
    });
  } catch (e: unknown) {
    // Codex SD-3 #5 + #6: branch on the typed error's structured
    // .code instead of substring-scanning a truncated message.
    const isRpc = e instanceof StrategyVersionsRpcError;
    const code = isRpc ? e.code : null;
    const fullMsg = e instanceof Error ? e.message : String(e);
    const errorDetail = fullMsg.length > 240 ? fullMsg.slice(0, 240) + "…" : fullMsg;

    console.error(
      `[strategy_admin_approve] correlation_id=${correlationId} ` +
      `target=${targetId} approve failed code=${code ?? "null"}:`,
      fullMsg
    );

    if (code === "23505") {
      // Unique violation — version_number already used by another
      // row, surfaced from the partial index on version_number.
      await writeAudit("rpc_unique_violation", audit, errorDetail);
      return NextResponse.json(
        {
          error: "approve failed",
          detail: errorDetail,
          correlation_id: correlationId,
        },
        { status: 409 }
      );
    }

    await writeAudit("rpc_failed", audit, errorDetail);
    return NextResponse.json(
      {
        error: "approve failed",
        detail: errorDetail,
        correlation_id: correlationId,
      },
      { status: 500 }
    );
  }

  console.log(
    `[strategy_admin_approve] correlation_id=${correlationId} ` +
    `persona=${persona} target=${targetId} ` +
    `version_number=${versionNumber} status=ok ` +
    `prior_canonical=${priorApproved?.id ?? "null"}`
  );

  await writeAudit("ok", audit, null);

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    approved_version_id: targetId,
    version_number: versionNumber,
    prior_canonical_id: priorApproved?.id ?? null,
  });
}
