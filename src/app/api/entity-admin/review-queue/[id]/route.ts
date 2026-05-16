// /api/entity-admin/review-queue/[id] — Order 5 BP-3.
//
// POST body:
//   { action: "approve", brand_id?: string, property_id?: string }
//     - brand_id / property_id are OVERRIDES. If absent, the RPC falls
//       back to the row's candidate_brand_id / candidate_property_id
//       under lock (so the fallback is race-safe with concurrent
//       resolver edits). If after fallback either is null, the RPC
//       raises and we return 400.
//     - Calls admin_approve_review_row RPC (migration 0020). RPC
//       atomically: locks pending row, finds-or-creates sponsorship,
//       guards against cross-sponsorship duplicate attribution,
//       updates the review row, writes audit_log. All-or-nothing.
//   { action: "reject" }
//     - Audit-only flip to review_status='rejected'. No canonical
//       state change.
//
// Idempotency: RPC's WHERE pending and reject's WHERE pending both
// gate against double-approve / double-reject. Concurrent winners
// flip the row; losers get 409.
//
// Error mapping: Postgres SQLSTATE codes via .code; raised-exception
// messages parsed for known cases. Codex BP-3 round-2 important #4.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  approveReviewRow,
  rejectReviewRow,
} from "@/lib/brand-property-store";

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

  // Reject path — no canonical change. Calls admin_reject_review_row
  // RPC which flips review_status to 'rejected' AND writes the audit_
  // log row inside one transaction (Codex round-3 important #2).
  if (action === "reject") {
    try {
      const flipped = await rejectReviewRow(id, persona);
      if (!flipped) {
        return NextResponse.json(
          { error: "row is not pending; nothing to reject" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[entity-admin/review-queue/id] POST reject:", msg);
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  // Approve path — pass overrides (possibly null) to the RPC. The RPC
  // does the fallback + final validation under lock. The audit row
  // is written inside the RPC transaction.
  const overrideBrandId = typeof body?.brand_id === "string" ? body.brand_id : null;
  const overridePropertyId = typeof body?.property_id === "string" ? body.property_id : null;
  if (overrideBrandId !== null && !UUID_RE.test(overrideBrandId)) {
    return NextResponse.json({ error: "brand_id must be a UUID" }, { status: 400 });
  }
  if (overridePropertyId !== null && !UUID_RE.test(overridePropertyId)) {
    return NextResponse.json({ error: "property_id must be a UUID" }, { status: 400 });
  }

  try {
    const { sponsorshipId } = await approveReviewRow(
      id,
      overrideBrandId,
      overridePropertyId,
      persona
    );
    return NextResponse.json({ ok: true, sponsorship_id: sponsorshipId });
  } catch (e: unknown) {
    const err = e as Error & { code?: string };
    const msg = err.message ?? String(e);
    // Map by Postgres SQLSTATE first (most stable), then by raised-
    // exception message text for the cases the RPC raises explicitly.
    let status = 500;
    if (err.code === "23503") {
      // FK violation — bad override IDs (referenced row doesn't exist).
      status = 400;
    } else if (/not pending or does not exist/i.test(msg)) {
      status = 409;
    } else if (/already attributed to sponsorship/i.test(msg)) {
      status = 409;
    } else if (/no source_item_id|orphaned/i.test(msg)) {
      status = 404;
    } else if (/approve requires both brand_id and property_id/i.test(msg)) {
      status = 400;
    } else if (/is missing or soft-deleted/i.test(msg)) {
      // Codex round-4 important #2: soft-delete guard error is
      // user-actionable (admin picked a soft-deleted entity by id).
      // Map to 400 so the UI surfaces a fixable validation message
      // rather than a generic 500.
      status = 400;
    } else if (/violates|check constraint/i.test(msg)) {
      status = 400;
    }
    console.warn("[entity-admin/review-queue/id] POST approve:", msg);
    return NextResponse.json({ error: msg }, { status });
  }
}
