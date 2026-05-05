// POST /api/tasks/:id/mark-followup
// Records a follow-up activity on a deal_task. Demo-session-cookie
// gated (any signed-in persona can mark a task they're looking at).
//
// Body (optional):
//   { "note"?: "...", "completed"?: boolean }
//
// If completed = true, the task is closed (status = 'done',
// completed_at = now). Otherwise just updates last_follow_up_at and
// resets escalation_state to 'none' so the cron stops aging it.

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getServiceClient } from "@/lib/supabase";
import { SESSION_COOKIE, isDemoUserId } from "@/lib/auth-demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE)?.value;
  if (!session || !isDemoUserId(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const note = typeof body?.note === "string" ? body.note.slice(0, 500) : null;
  const completed = body?.completed === true;

  const supa = getServiceClient();

  const update: Record<string, unknown> = {
    last_follow_up_at: new Date().toISOString(),
    escalation_state: "none",
    updated_at: new Date().toISOString(),
  };
  if (completed) {
    update.status = "done";
    update.completed_at = new Date().toISOString();
  } else if (note) {
    // KNOWN DEBT: deal_tasks has no notes column, and reminder_events
    // has no neutral-context note column either. We stash the note in
    // reminder_events.error_message below for v0.1 — semantically muddy
    // but the cleanest spot for a demo. PR-8 (governance) should add a
    // proper notes/metadata jsonb column and stop overloading error_message.
  }

  const { data, error } = await supa
    .from("deal_tasks")
    .update(update)
    .eq("id", id)
    .select("id, deal_id, assigned_user_id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "task not found" }, { status: 404 });

  const taskRow = data as { id: string; deal_id: string; assigned_user_id: string | null };
  await supa.from("reminder_events").insert({
    deal_id: taskRow.deal_id,
    task_id: taskRow.id,
    user_id: session,
    event_type: completed ? "task_completed" : "task_followup",
    scheduled_for: new Date().toISOString(),
    sent_at: new Date().toISOString(),
    channel: "in_app",
    status: "sent",
    error_message: note,
  });

  return NextResponse.json({ ok: true, completed });
}
