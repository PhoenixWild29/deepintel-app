// POST /api/feedback { user_id, item_id, action, note? }
// Implicit + explicit feedback signals. Used by the Evaluator agent in v0.2.

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getServiceClient } from "@/lib/supabase";
import { SESSION_COOKIE, isDemoUserId } from "@/lib/auth-demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID = new Set(["open", "dismiss", "forward", "thumbs_up", "thumbs_down", "save"]);

export async function POST(req: NextRequest) {
  // Demo gate: derive user_id from session, not from request body. The
  // body's user_id field is ignored — feedback is always attributed to
  // the logged-in user.
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE)?.value;
  if (!session || !isDemoUserId(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  if (!body.item_id || !VALID.has(body.action)) {
    return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  }

  const supa = getServiceClient();
  const { error } = await supa.from("feedback").insert({
    user_id: session,
    item_id: body.item_id,
    action: body.action,
    note: body.note || null,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
