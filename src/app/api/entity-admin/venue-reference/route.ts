import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireAdmin() {
  const persona = await getSessionPersona();
  if (!persona) return { persona: null, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!isStrategyAdmin(persona)) return { persona: null, response: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  return { persona, response: null };
}

export async function GET() {
  const auth = await requireAdmin();
  if (auth.response) return auth.response;
  const result = await getServiceClient().from("sportsbiz_venue_reference")
    .select("id, property_id, display_name, active, review_status, source_label, source_date, notes, reviewed_at, properties(canonical_name, property_kind)")
    .order("display_name", { ascending: true });
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
  return NextResponse.json({ venues: result.data });
}

// Adds or edits a pending reference row. A separate PATCH confirmation is
// required before the venue participates in opportunity queries.
export async function POST(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.response || !auth.persona) return auth.response;
  const body = await req.json().catch(() => ({}));
  const propertyId = typeof body.property_id === "string" ? body.property_id : "";
  const sourceLabel = typeof body.source_label === "string" ? body.source_label.trim() : "";
  const sourceDate = typeof body.source_date === "string" ? body.source_date : "";
  if (!propertyId || !sourceLabel || !/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
    return NextResponse.json({ error: "property_id, source_label, and source_date (YYYY-MM-DD) are required" }, { status: 400 });
  }
  const supa = getServiceClient();
  const property = await supa.from("properties").select("id, canonical_name").eq("id", propertyId).eq("is_deleted", false).maybeSingle();
  if (property.error) return NextResponse.json({ error: property.error.message }, { status: 500 });
  if (!property.data) return NextResponse.json({ error: "property not found" }, { status: 404 });
  const result = await supa.from("sportsbiz_venue_reference").upsert({
    property_id: propertyId,
    display_name: typeof body.display_name === "string" && body.display_name.trim() ? body.display_name.trim() : property.data.canonical_name,
    active: false,
    review_status: "pending",
    source_label: sourceLabel,
    source_date: sourceDate,
    notes: typeof body.notes === "string" ? body.notes.trim() || null : null,
    created_by_persona_id: auth.persona,
    reviewed_by_persona_id: null,
    reviewed_at: null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "property_id" }).select("*").single();
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
  return NextResponse.json({ venue: result.data }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdmin();
  if (auth.response || !auth.persona) return auth.response;
  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : "";
  const action = body.action;
  if (!id || !["confirm", "reject", "deactivate"].includes(action)) {
    return NextResponse.json({ error: "id and action (confirm, reject, deactivate) are required" }, { status: 400 });
  }
  const now = new Date().toISOString();
  const update = action === "confirm"
    ? { active: true, review_status: "confirmed", reviewed_by_persona_id: auth.persona, reviewed_at: now, updated_at: now }
    : action === "reject"
      ? { active: false, review_status: "rejected", reviewed_by_persona_id: auth.persona, reviewed_at: now, updated_at: now }
      : { active: false, updated_at: now };
  const result = await getServiceClient().from("sportsbiz_venue_reference").update(update).eq("id", id).select("*").maybeSingle();
  if (result.error) return NextResponse.json({ error: result.error.message }, { status: 500 });
  if (!result.data) return NextResponse.json({ error: "venue reference not found" }, { status: 404 });
  return NextResponse.json({ venue: result.data });
}
