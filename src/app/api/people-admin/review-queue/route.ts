// /api/people-admin/review-queue - Order 6 P6-3.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
const STATUSES = new Set([
  "pending",
  "approved",
  "rejected",
  "needs_more_evidence",
  "auto_linked_audit_only",
]);

export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status") ?? "pending";
  const status = statusParam === "all" || STATUSES.has(statusParam) ? statusParam : "pending";
  const rawLimit = parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? rawLimit : DEFAULT_LIMIT, MAX_LIMIT));

  try {
    const supa = getServiceClient();
    let query = supa
      .from("relationship_review_queue")
      .select(
        `
        *,
        item:items!source_item_id(headline, source_name, source_category, published_at),
        candidate_person:account_people!candidate_person_id(full_name, title, current_title),
        subject_person:account_people!candidate_subject_person_id(full_name, title, current_title),
        object_person:account_people!candidate_object_person_id(full_name, title, current_title),
        object_account:accounts!candidate_object_account_id(canonical_name),
        object_brand:brands!candidate_object_brand_id(canonical_name),
        object_property:properties!candidate_object_property_id(canonical_name)
      `
      )
      .order("created_at", { ascending: false })
      .limit(limit);

    if (status !== "all") {
      query = query.eq("review_status", status);
    }

    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return NextResponse.json({ entries: data ?? [] });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[people-admin/review-queue] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
