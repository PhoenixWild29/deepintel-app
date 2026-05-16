// /api/entity-admin/review-queue/[id] — Order 5 BP-3.
//   POST { action: "approve" | "reject" } — transition a pending row
//   to a human-verb status. Records reviewer + timestamp per the
//   lifecycle CHECK in migration 0018.
//
// Approve is purely an audit transition (the canonical sponsorship
// link, if any, was made by the resolver_auto_link RPC at resolver
// time). Reject is also audit-only.
//
// Idempotency: the store helper's WHERE review_status='pending' clause
// means double-clicks or concurrent reviewers don't overwrite a row
// that has already been transitioned.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { setReviewStatus } from "@/lib/brand-property-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== "approve" && action !== "reject") {
    return NextResponse.json(
      { error: "action must be 'approve' or 'reject'" },
      { status: 400 }
    );
  }
  const newStatus = action === "approve" ? "approved" : "rejected";

  try {
    const entry = await setReviewStatus(id, newStatus, persona);
    return NextResponse.json({ entry });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    // PostgREST returns "No rows" / similar when the WHERE matches nothing
    // (already non-pending or doesn't exist). 409 surfaces "stale UI" to
    // the admin.
    const status = /no rows|not found|0 rows/i.test(msg) ? 409 : 500;
    console.warn("[entity-admin/review-queue/id] POST:", msg);
    return NextResponse.json({ error: msg }, { status });
  }
}
