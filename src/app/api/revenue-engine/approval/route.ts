// POST /api/revenue-engine/approval
//
// Body:
//   item_id: uuid
//   implementation_md_hash: 16-hex sha
//   outreach_md_hash:       16-hex sha
//   outreach_md:            full Outreach.mds verbatim (CH-1)
//   angle_summary?:         optional one-line angle from Implementation.md
//                           ## Suggested outreach angle (CH-1)
//
// CH-1 changes:
//   - The route is now the substantive persistence point for approved
//     Outreach. comms_history (content store) is written FIRST, then
//     audit_log (governance metadata) is written with args.comms_history_id
//     pointing back at the comms row. comms persistence is required
//     for API success — if it fails, the API returns 500 and the user
//     can retry. audit failure after a successful comms write is
//     non-blocking and surfaces as audit_warning in the response.
//
//   - outreach_md is hash-validated server-side (sha16 recompute) so
//     the comms row's content can never drift from its hash. Same
//     chain-by-construction pattern as RE-3a.
//
// What we do NOT do here:
//   - No actual email sending. Hard requirement from the v0.1 spec.
//   - No backfill of pre-CH-1 approval rows (the markdown isn't
//     recoverable from old audit rows — CH-1 takes effect prospectively).

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isSha16, sha16 } from "@/lib/hashes";
import {
  extractOutreachSubject,
  fallbackAngleFromOutreach,
  writeCommsHistory,
} from "@/lib/comms-history";
import { getOversightFlagsForProspect } from "@/lib/oversight-flag-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OUTREACH_MD_MAX_CHARS = 12000;
const ANGLE_SUMMARY_MAX_CHARS = 280;

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  const implHash = typeof body?.implementation_md_hash === "string" ? body.implementation_md_hash : "";
  const outreachHash = typeof body?.outreach_md_hash === "string" ? body.outreach_md_hash : "";
  const outreachMd = typeof body?.outreach_md === "string" ? body.outreach_md : "";
  const clientAngleRaw = typeof body?.angle_summary === "string" ? body.angle_summary : null;

  if (!UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }
  if (!isSha16(implHash)) {
    return NextResponse.json({ error: "implementation_md_hash required (16 hex chars)" }, { status: 400 });
  }
  if (!isSha16(outreachHash)) {
    return NextResponse.json({ error: "outreach_md_hash required (16 hex chars)" }, { status: 400 });
  }
  if (!outreachMd.trim()) {
    return NextResponse.json({ error: "outreach_md required" }, { status: 400 });
  }
  if (outreachMd.length > OUTREACH_MD_MAX_CHARS) {
    return NextResponse.json(
      { error: `outreach_md too long (max ${OUTREACH_MD_MAX_CHARS} chars)` },
      { status: 400 }
    );
  }

  // Chain-by-construction: server recomputes sha16 over outreach_md
  // and rejects if it doesn't match the supplied hash. Same pattern
  // as RE-3a's Outreach route validating expected_implementation_hash.
  const computedOutreachHash = sha16(outreachMd);
  if (computedOutreachHash !== outreachHash.toLowerCase()) {
    console.warn(
      `[revenue_engine_approval_demo] correlation_id=${correlationId} outreach_md hash mismatch ` +
      `client=${outreachHash} computed=${computedOutreachHash}`
    );
    return NextResponse.json(
      { error: "outreach_md hash mismatch — content does not match the supplied hash" },
      { status: 400 }
    );
  }

  // angle_summary: prefer client-supplied (extracted from Implementation.md
  // ## Suggested outreach angle), validated and capped. Fall back to
  // first non-empty paragraph of the Outreach Body section. Else null.
  let angleSummary: string | null = null;
  if (clientAngleRaw && clientAngleRaw.trim()) {
    angleSummary = clientAngleRaw.trim().slice(0, ANGLE_SUMMARY_MAX_CHARS);
  } else {
    angleSummary = fallbackAngleFromOutreach(outreachMd);
  }

  const subject = extractOutreachSubject(outreachMd);

  console.log(
    `[revenue_engine_approval_demo] correlation_id=${correlationId} item_id=${itemId} ` +
    `persona=${persona} impl_hash=${implHash} outreach_hash=${outreachHash} ` +
    `outreach_md_length=${outreachMd.length} subject_present=${subject !== null} ` +
    `angle_present=${angleSummary !== null}`
  );

  // SO-3a: High-flag block on the approval gate. Per Spec_Order_2 §2.3
  // and §5: "A High-severity flag must be resolved before the Outreach
  // can be approved through the gate. The Send button locks until High
  // flags are addressed. Medium and Low flags are advisory; the user
  // can approve through them."
  //
  // Codex SO-3a tightener: use the SAME prospect scope as the SO-2
  // reader so the UI's currentOversight.high_count and the server's
  // block agree. Reusing getOversightFlagsForProspect() — slightly more
  // queries than a bespoke counter, but it eliminates UI/server drift.
  //
  // Failure-mode: a query failure here is treated as "fail closed" —
  // we'd rather block a legitimate approval and let the user retry
  // than fail open and let an unresolved High-flag hallucination ship.
  const supa = getServiceClient();
  try {
    const oversightSummary = await getOversightFlagsForProspect(
      itemId,
      { status: "open" },
      supa
    );
    if (oversightSummary.high_count > 0) {
      console.warn(
        `[revenue_engine_approval_demo] correlation_id=${correlationId} item_id=${itemId} ` +
        `approval blocked — ${oversightSummary.high_count} open High flags`
      );
      return NextResponse.json(
        {
          error: "approval blocked",
          high_flags_open: oversightSummary.high_count,
          message: `${oversightSummary.high_count} High oversight ${oversightSummary.high_count === 1 ? "flag" : "flags"} must be resolved before sending`,
        },
        { status: 400 }
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_approval_demo] correlation_id=${correlationId} oversight high-flag check failed:`,
      msg
    );
    return NextResponse.json(
      {
        error: "approval blocked",
        message: "Oversight check unavailable; try again shortly.",
      },
      { status: 500 }
    );
  }

  // CH-1 write order: comms_history FIRST. If this fails, the API
  // fails — comms persistence is the substantive contract for an
  // approval click. (audit_log row coming next is governance only;
  // we don't want to log "approval happened" if the content didn't land.)
  let commsHistoryId: string;
  try {
    const entry = await writeCommsHistory(
      {
        itemId,
        personaId: persona,
        outreachMarkdown: outreachMd,
        outreachMdHash: computedOutreachHash,
        implementationMdHash: implHash,
        correlationId,
        subject,
        angleSummary,
      },
      supa
    );
    commsHistoryId = entry.id;
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[revenue_engine_approval_demo] correlation_id=${correlationId} comms_history write failed:`,
      msg
    );
    return NextResponse.json(
      { error: `comms_history write failed: ${msg}` },
      { status: 500 }
    );
  }

  // audit_log row references comms_history_id by foreign-key-ish join.
  // The audit_log schema doesn't carry a true FK (it's a JSONB args
  // pattern table); the value lives in args so any audit query can
  // hop into comms_history. Audit failure here is non-blocking — the
  // content already landed; we surface the warning to the client.
  let auditWarning = false;
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_approval_demo",
      tool: "approve_outreach_demo",
      args: {
        correlation_id: correlationId,
        item_id: itemId,
        persona_id: persona,
        implementation_md_hash: implHash,
        outreach_md_hash: outreachHash,
        comms_history_id: commsHistoryId,
        sent: false,
        prototype: true,
      },
      result_hash: outreachHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[revenue_engine_approval_demo] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
      auditWarning = true;
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_approval_demo] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
    auditWarning = true;
  }

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    comms_history_id: commsHistoryId,
    ...(auditWarning ? { audit_warning: true } : {}),
  });
}
