// POST /api/feedback { user_id, item_id, action, note? }
// Implicit + explicit feedback signals. Used by the Evaluator agent in v0.2.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID = new Set(["open", "dismiss", "forward", "thumbs_up", "thumbs_down", "save"]);

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  if (!body.user_id || !body.item_id || !VALID.has(body.action)) {
    return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  }

  const supa = getServiceClient();
  const { error } = await supa.from("feedback").insert({
    user_id: body.user_id,
    item_id: body.item_id,
    action: body.action,
    note: body.note || null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
