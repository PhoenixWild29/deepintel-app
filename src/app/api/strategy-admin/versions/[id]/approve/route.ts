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
// Audit: every approve attempt writes one audit_log row, including
// failures, with action="approve_strategy_version" and args carrying
// the target id, prior canonical id, version_number, persona, and
// outcome. result_hash carries the approved row's id (uuid) on
// success; null otherwise.

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyReviewer } from "@/lib/strategy-roles";
import {
  approveStrategyVersion,
  getCurrentApprovedVersion,
  getStrategyVersionById,
} from "@/lib/strategy-versions-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VERSION_NUMBER_RE = /^v[0-9]+\.[0-9]+$/;
const APPROVAL_NOTES_MAX = 2000;

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const correlationId = randomUUID();

  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isStrategyReviewer(persona)) {
    return NextResponse.json(
      { error: "reviewer role required" },
      { status: 403 }
    );
  }

  const { id: targetId } = await ctx.params;
  if (!UUID_RE.test(targetId)) {
    return NextResponse.json(
      { error: "id must be a uuid" },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const versionNumberRaw = body?.version_number;
  const notesRaw = body?.approval_notes;

  if (typeof versionNumberRaw !== "string") {
    return NextResponse.json(
      { error: "version_number must be a string" },
      { status: 400 }
    );
  }
  const versionNumber = versionNumberRaw.trim();
  if (!VERSION_NUMBER_RE.test(versionNumber)) {
    return NextResponse.json(
      { error: "version_number must match vMAJOR.MINOR (e.g. v0.2)" },
      { status: 400 }
    );
  }

  let approvalNotes: string | null = null;
  if (notesRaw !== undefined && notesRaw !== null && notesRaw !== "") {
    if (typeof notesRaw !== "string") {
      return NextResponse.json(
        { error: "approval_notes must be a string" },
        { status: 400 }
      );
    }
    const notesTrim = notesRaw.trim();
    if (notesTrim.length > APPROVAL_NOTES_MAX) {
      return NextResponse.json(
        {
          error: `approval_notes exceeds ${APPROVAL_NOTES_MAX} chars`,
        },
        { status: 400 }
      );
    }
    if (notesTrim.length > 0) approvalNotes = notesTrim;
  }

  // Pre-flight reads so we can give clean 404/409 responses before
  // hitting the RPC (which would surface a less-friendly DB error
  // string), and so the audit row can stamp the prior canonical id.
  let target;
  try {
    target = await getStrategyVersionById(targetId);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json(
      { error: `target read failed: ${msg}` },
      { status: 500 }
    );
  }
  if (!target) {
    return NextResponse.json(
      { error: "target version not found" },
      { status: 404 }
    );
  }
  if (target.status === "approved") {
    return NextResponse.json(
      { error: "target is already the current canonical" },
      { status: 409 }
    );
  }
  if (target.status !== "draft" && target.status !== "archived") {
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
    return NextResponse.json(
      { error: `prior canonical read failed: ${msg}` },
      { status: 500 }
    );
  }

  let approveStatus: "ok" | "error" = "error";
  let approveError: string | null = null;
  try {
    await approveStrategyVersion({
      targetId,
      versionNumber,
      approverPersonaId: persona,
      approvalNotes,
    });
    approveStatus = "ok";
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    approveError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.error(
      `[strategy_admin_approve] correlation_id=${correlationId} ` +
      `target=${targetId} approve failed:`,
      msg
    );
  }

  console.log(
    `[strategy_admin_approve] correlation_id=${correlationId} ` +
    `persona=${persona} target=${targetId} ` +
    `version_number=${versionNumber} status=${approveStatus} ` +
    `prior_canonical=${priorApproved?.id ?? "null"}`
  );

  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "strategy_dev_agent",
      tool: "approve_strategy_version",
      args: {
        correlation_id: correlationId,
        approver_persona_id: persona,
        target_version_id: targetId,
        target_prior_status: target.status,
        version_number: versionNumber,
        approval_notes_length: approvalNotes?.length ?? 0,
        prior_canonical_id: priorApproved?.id ?? null,
        prior_canonical_version_number: priorApproved?.version_number ?? null,
        approve_status: approveStatus,
        approve_error: approveError,
      },
      result_hash: approveStatus === "ok" ? targetId : null,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[strategy_admin_approve] correlation_id=${correlationId} audit insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[strategy_admin_approve] correlation_id=${correlationId} audit insert threw:`,
      msg
    );
  }

  if (approveStatus !== "ok") {
    // Map the most common DB error (version_number unique violation)
    // to 409 so the UI can surface "version number already used" cleanly.
    const status = approveError && approveError.includes("23505") ? 409 : 500;
    return NextResponse.json(
      {
        error: "approve failed",
        detail: approveError,
        correlation_id: correlationId,
      },
      { status }
    );
  }

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    approved_version_id: targetId,
    version_number: versionNumber,
    prior_canonical_id: priorApproved?.id ?? null,
  });
}
