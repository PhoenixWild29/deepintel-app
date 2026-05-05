// POST /api/deals/:id/generate-renewal-task
// Force-create a renewal_outreach task for a specific deal. Useful for
// demo seeding ahead of the daily cron run. Bearer CRON_SECRET.
//
// Body (optional):
//   { "assigned_user_id"?: "steve|dave|sarah|jason" }
//
// If assigned_user_id is omitted, the deterministic owner resolver is
// used (item recommendation -> 'dave' fallback).

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { resolveDealOwner } from "@/lib/deal-maintenance";
import type { PersonaId } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_PERSONAS: PersonaId[] = ["steve", "dave", "sarah", "jason"];

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const supa = getServiceClient();

  const { data: dealRow, error: dealErr } = await supa
    .from("deals")
    .select("id, source_item_id, renewal_target_date")
    .eq("id", id)
    .maybeSingle();
  if (dealErr) return NextResponse.json({ error: dealErr.message }, { status: 500 });
  if (!dealRow) return NextResponse.json({ error: "deal not found" }, { status: 404 });
  const deal = dealRow as { id: string; source_item_id: string | null; renewal_target_date: string | null };
  if (!deal.renewal_target_date) {
    return NextResponse.json({ error: "deal has no renewal_target_date" }, { status: 400 });
  }

  const requested = typeof body?.assigned_user_id === "string" ? body.assigned_user_id : null;
  const owner: PersonaId =
    requested && VALID_PERSONAS.includes(requested as PersonaId)
      ? (requested as PersonaId)
      : await resolveDealOwner(deal, supa);

  // Skip if there's already an open one (the partial unique index would
  // also reject, but a clean message is friendlier).
  const { data: existing } = await supa
    .from("deal_tasks")
    .select("id")
    .eq("deal_id", deal.id)
    .eq("task_type", "renewal_outreach")
    .eq("status", "open")
    .maybeSingle();
  if (existing) {
    return NextResponse.json({ ok: true, task_id: (existing as { id: string }).id, already_existed: true });
  }

  const { data: created, error: createErr } = await supa
    .from("deal_tasks")
    .insert({
      deal_id: deal.id,
      assigned_user_id: owner,
      task_type: "renewal_outreach",
      due_date: deal.renewal_target_date,
      status: "open",
      source: "manual",
    })
    .select("id")
    .maybeSingle();
  if (createErr) return NextResponse.json({ error: createErr.message }, { status: 500 });

  return NextResponse.json({
    ok: true,
    task_id: (created as { id: string } | null)?.id,
    assigned_user_id: owner,
    due_date: deal.renewal_target_date,
  });
}
