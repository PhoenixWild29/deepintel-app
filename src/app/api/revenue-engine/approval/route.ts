// POST /api/revenue-engine/approval
// Body: { item_id: string, implementation_md_hash: string, outreach_md_hash: string }
//
// Records an explicit human-in-the-loop "Approved (demo)" event for
// the audit trail. NO email is sent. NO draft is persisted. The
// approval transition itself is local UI state per the spec; this
// route exists purely so the demo narrative can show that every
// approve action leaves an audit row.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH_RE = /^[0-9a-f]{16}$/i;

export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  const implHash = typeof body?.implementation_md_hash === "string" ? body.implementation_md_hash : "";
  const outreachHash = typeof body?.outreach_md_hash === "string" ? body.outreach_md_hash : "";

  if (!UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }
  if (!HASH_RE.test(implHash)) {
    return NextResponse.json({ error: "implementation_md_hash required (16 hex chars)" }, { status: 400 });
  }
  if (!HASH_RE.test(outreachHash)) {
    return NextResponse.json({ error: "outreach_md_hash required (16 hex chars)" }, { status: 400 });
  }

  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_approval_demo",
      tool: "approve_outreach_demo",
      args: {
        item_id: itemId,
        persona_id: persona,
        implementation_md_hash: implHash,
        outreach_md_hash: outreachHash,
        // Explicit reminder in the audit trail that no actual send
        // occurred — the spec is unambiguous on this.
        sent: false,
        prototype: true,
      },
      result_hash: outreachHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn("[revenue_engine_approval_demo] audit_log insert returned error:", auditError.message);
      return NextResponse.json({ error: auditError.message }, { status: 500 });
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[revenue_engine_approval_demo] audit_log insert threw:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
