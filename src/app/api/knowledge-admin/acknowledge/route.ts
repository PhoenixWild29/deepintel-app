// POST /api/knowledge-admin/acknowledge
//
// Spec_Order_4 §2.2: "No ingestion path may set verification status
// to 'canonical' programmatically. 'canonical' is set by an admin
// acknowledging the content. This protects the corpus from
// auto-poisoning when a source publishes a correction."
//
// This route is that path. An admin reviews a knowledge_items row
// in the /knowledge-admin surface and promotes it to canonical with
// one click. The store helper stamps acknowledged_by +
// acknowledged_at as a side effect (the lifecycle CHECK constraint
// from migration 0017 requires both for canonical rows).
//
// Body: { id }
// Audit: agent_id="knowledge_base", tool="acknowledge_canonical".

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  acknowledgeKnowledgeItem,
  getKnowledgeItemById,
} from "@/lib/knowledge-items-store";
import type { PersonaId } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface AuditCtx {
  correlationId: string;
  persona: PersonaId | null;
  targetId: string | null;
  priorStatus: string | null;
  outcome: string;
}

async function writeAudit(ctx: AuditCtx, errorDetail: string | null): Promise<void> {
  const supa = getServiceClient();
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "knowledge_base",
      tool: "acknowledge_canonical",
      args: {
        correlation_id: ctx.correlationId,
        acknowledger_persona_id: ctx.persona,
        target_id: ctx.targetId,
        prior_verification_status: ctx.priorStatus,
        outcome: ctx.outcome,
        error_detail: errorDetail,
      },
      // Acknowledge is a state transition, not a hashed artifact —
      // result_hash stays null, same convention SD-3 settled on.
      result_hash: null,
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[knowledge_acknowledge] correlation_id=${ctx.correlationId} audit insert returned error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[knowledge_acknowledge] correlation_id=${ctx.correlationId} audit insert threw:`,
      msg
    );
  }
}

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const audit: AuditCtx = {
    correlationId,
    persona,
    targetId: null,
    priorStatus: null,
    outcome: "not_admin",
  };

  if (!isStrategyAdmin(persona)) {
    await writeAudit(audit, null);
    return NextResponse.json(
      { error: "admin role required" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const idRaw = body?.id;
  if (typeof idRaw !== "string" || !UUID_RE.test(idRaw)) {
    audit.outcome = "bad_id";
    await writeAudit(audit, null);
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }
  audit.targetId = idRaw;

  // Pre-flight: read the row so we can stamp prior_status in audit
  // and reject the (rare) attempt to "acknowledge" a superseded row.
  let target;
  try {
    target = await getKnowledgeItemById(idRaw);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    audit.outcome = "target_read_error";
    await writeAudit(audit, msg);
    return NextResponse.json(
      { error: `target read failed: ${msg}` },
      { status: 500 }
    );
  }
  if (!target) {
    audit.outcome = "target_not_found";
    await writeAudit(audit, null);
    return NextResponse.json(
      { error: "target not found" },
      { status: 404 }
    );
  }
  audit.priorStatus = target.verification_status;

  if (target.superseded_by) {
    audit.outcome = "target_superseded";
    await writeAudit(audit, null);
    return NextResponse.json(
      {
        error:
          "target row has been superseded; acknowledge the newer revision instead",
        superseded_by: target.superseded_by,
      },
      { status: 409 }
    );
  }
  if (target.verification_status === "canonical") {
    audit.outcome = "already_canonical";
    await writeAudit(audit, null);
    return NextResponse.json(
      { error: "target is already canonical" },
      { status: 409 }
    );
  }

  try {
    await acknowledgeKnowledgeItem(idRaw, persona);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    audit.outcome = "update_error";
    await writeAudit(audit, msg);
    console.error(
      `[knowledge_acknowledge] correlation_id=${correlationId} update failed:`,
      msg
    );
    return NextResponse.json(
      { error: "acknowledge failed", detail: msg, correlation_id: correlationId },
      { status: 500 }
    );
  }

  audit.outcome = "ok";
  await writeAudit(audit, null);

  console.log(
    `[knowledge_acknowledge] correlation_id=${correlationId} ` +
    `persona=${persona} target=${idRaw} prior_status=${target.verification_status}`
  );

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    id: idRaw,
    verification_status: "canonical",
  });
}
