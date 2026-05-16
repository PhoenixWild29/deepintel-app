// /api/entity-admin/review-queue/[id] — Order 5 BP-3.
//
// POST body:
//   { action: "approve", brand_id?: string, property_id?: string }
//     - Promotes the pending row into canonical state. Calls the
//       admin_approve_review_row RPC (migration 0020) which finds-or-
//       creates a Sponsorship for (final_brand_id, final_property_id),
//       appends the row's source_item_id, and updates the review row
//       with the link + reviewer stamps.
//     - brand_id / property_id are OVERRIDES. If absent, the route
//       falls back to the row's existing candidate_brand_id /
//       candidate_property_id. If after fallback either is still null,
//       returns 400 ("approve requires a brand and a property") —
//       admin must promote the missing canonical entity in the Brands
//       or Properties tab first, then retry approval with the new id.
//   { action: "reject" }
//     - Audit-only flip to review_status='rejected'. No canonical
//       state change. The resolver's original candidate fields are
//       preserved for forensics.
//
// Codex BP-3 round-1 blockers #1 + #2: prior version was an audit-only
// pass-through with no curation. Approve now performs actual canonical
// promotion; admin can override the resolver's candidates.
//
// Idempotency: the RPC and the reject UPDATE both filter on
// review_status='pending'. Already-non-pending rows return 409.
//
// Audit: every action writes an audit_log row via
// writeReviewActionAudit so per-action provenance (reviewer, override
// flags, resulting sponsorship_id) is forensically queryable —
// independent of the lifecycle CHECK columns on the row itself.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  approveReviewRow,
  rejectReviewRow,
  getReviewRow,
  writeReviewActionAudit,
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

  // Reject path — no canonical change.
  if (action === "reject") {
    try {
      const row = await rejectReviewRow(id, persona);
      if (!row) {
        // No rows matched WHERE review_status='pending' — already non-
        // pending (or doesn't exist). 409 surfaces stale UI to admin.
        return NextResponse.json(
          { error: "row is not pending; nothing to reject" },
          { status: 409 }
        );
      }
      await writeReviewActionAudit(id, "reject", persona, {
        source_item_id: row.source_item_id,
      });
      return NextResponse.json({ entry: row });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[entity-admin/review-queue/id] POST reject:", msg);
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  // Approve path — fetch the row to compute final brand/property
  // with override fallback.
  let row;
  try {
    row = await getReviewRow(id);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity-admin/review-queue/id] POST approve fetch:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "review row not found" }, { status: 404 });
  }
  if (row.review_status !== "pending") {
    return NextResponse.json(
      { error: `row is ${row.review_status}; nothing to approve` },
      { status: 409 }
    );
  }

  const overrideBrandId = typeof body?.brand_id === "string" ? body.brand_id : null;
  const overridePropertyId = typeof body?.property_id === "string" ? body.property_id : null;
  if (overrideBrandId !== null && !UUID_RE.test(overrideBrandId)) {
    return NextResponse.json({ error: "brand_id must be a UUID" }, { status: 400 });
  }
  if (overridePropertyId !== null && !UUID_RE.test(overridePropertyId)) {
    return NextResponse.json({ error: "property_id must be a UUID" }, { status: 400 });
  }

  const finalBrandId = overrideBrandId ?? row.candidate_brand_id;
  const finalPropertyId = overridePropertyId ?? row.candidate_property_id;
  if (!finalBrandId || !finalPropertyId) {
    return NextResponse.json(
      {
        error:
          "approve requires both brand_id and property_id (either from the resolver's candidates or as override). Promote the missing entity in the Brands/Properties tab first.",
      },
      { status: 400 }
    );
  }

  try {
    const { sponsorshipId } = await approveReviewRow(
      id,
      finalBrandId,
      finalPropertyId,
      persona
    );
    await writeReviewActionAudit(id, "approve", persona, {
      sponsorship_id: sponsorshipId,
      final_brand_id: finalBrandId,
      final_property_id: finalPropertyId,
      overrode_brand: overrideBrandId !== null && overrideBrandId !== row.candidate_brand_id,
      overrode_property:
        overridePropertyId !== null && overridePropertyId !== row.candidate_property_id,
      source_item_id: row.source_item_id,
    });
    return NextResponse.json({
      ok: true,
      sponsorship_id: sponsorshipId,
      final_brand_id: finalBrandId,
      final_property_id: finalPropertyId,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    // RPC raises 'not pending' / 'not found' / 'failed to find or
    // create sponsorship' as user-actionable. Map to 409/400 where
    // appropriate.
    let status = 500;
    if (/not pending/i.test(msg)) status = 409;
    else if (/not found|no source_item_id/i.test(msg)) status = 404;
    else if (/violates|check constraint|foreign key/i.test(msg)) status = 400;
    console.warn("[entity-admin/review-queue/id] POST approve:", msg);
    return NextResponse.json({ error: msg }, { status });
  }
}
