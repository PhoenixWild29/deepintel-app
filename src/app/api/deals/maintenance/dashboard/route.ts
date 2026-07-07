// GET /api/deals/maintenance/dashboard
// Aggregated payload for the DEAL OPS UI tab. Three sections:
//   - upcoming_renewals: deals with renewal_target_date in the next 200 days
//   - overdue_followups: open tasks past their due_date
//   - escalations:        open tasks marked escalation_state = 'aged'
//
// Demo-session-cookie gated (same pattern as /api/briefing/[userId]).
// Read-only.

import { NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { RENEWAL_WINDOW_DAYS } from "@/lib/deal-maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DashboardCard {
  deal_id: string;
  deal_name: string;
  account_id: string;
  account_name: string;
  end_date: string | null;
  renewal_target_date: string | null;
  days_to_renewal: number | null;
  amount: number | null;
  currency: string | null;
  task_id: string | null;
  task_due_date: string | null;
  task_status: string | null;
  escalation_state: string | null;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  notes: string | null;
}

interface DealJoinRow {
  id: string;
  deal_name: string;
  end_date: string | null;
  renewal_target_date: string | null;
  amount: number | null;
  currency: string | null;
  notes: string | null;
  account_id: string;
  accounts: { canonical_name: string }[] | { canonical_name: string } | null;
}

interface TaskJoinRow {
  id: string;
  deal_id: string;
  due_date: string;
  status: string;
  escalation_state: string | null;
  assigned_user_id: string | null;
  deals: DealJoinRow | DealJoinRow[] | null;
  profiles: { name: string }[] | { name: string } | null;
}

function pickOne<T>(field: T | T[] | null): T | null {
  if (!field) return null;
  return Array.isArray(field) ? field[0] ?? null : field;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const today = new Date(todayUtc() + "T00:00:00Z").getTime();
  const target = new Date(dateStr + "T00:00:00Z").getTime();
  return Math.round((target - today) / 86400000);
}

export async function GET() {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supa = getServiceClient();
  const today = todayUtc();
  const horizon = daysFromNow(RENEWAL_WINDOW_DAYS);
  let upcomingRenewalsError: string | null = null;
  let overdueFollowupsError: string | null = null;
  let escalationsError: string | null = null;

  // 1) Upcoming renewals — deals with renewal_target_date within window.
  const { data: dealsRows, error: dealsErr } = await supa
    .from("deals")
    .select("id, deal_name, end_date, renewal_target_date, amount, currency, notes, account_id, accounts(canonical_name)")
    .eq("status", "active")
    .gte("renewal_target_date", today)
    .lte("renewal_target_date", horizon)
    .order("renewal_target_date", { ascending: true });
  if (dealsErr) {
    console.warn("[deals-dashboard] upcoming renewals query error:", dealsErr.message);
    upcomingRenewalsError = dealsErr.message;
  }
  const deals = dealsErr ? [] : (dealsRows as DealJoinRow[] | null) || [];
  const dealIds = deals.map((d) => d.id);

  // Pull tasks + assignee profile for these deals.
  const tasksByDeal = new Map<string, TaskJoinRow>();
  if (dealIds.length > 0) {
    const { data: taskRows, error: taskErr } = await supa
      .from("deal_tasks")
      .select("id, deal_id, due_date, status, escalation_state, assigned_user_id, profiles:assigned_user_id(name)")
      .eq("task_type", "renewal_outreach")
      .in("deal_id", dealIds)
      .order("created_at", { ascending: false });
    if (taskErr) {
      console.warn("[deals-dashboard] upcoming tasks query error:", taskErr.message);
      upcomingRenewalsError = taskErr.message;
    } else {
      for (const t of (taskRows as TaskJoinRow[] | null) || []) {
        // Keep newest first; only one row per deal.
        if (!tasksByDeal.has(t.deal_id)) tasksByDeal.set(t.deal_id, t);
      }
    }
  }

  const upcoming: DashboardCard[] = deals.map((d) => {
    const task = tasksByDeal.get(d.id);
    const assignee = task ? pickOne(task.profiles) : null;
    return {
      deal_id: d.id,
      deal_name: d.deal_name,
      account_id: d.account_id,
      account_name: pickOne(d.accounts)?.canonical_name || "Unknown",
      end_date: d.end_date,
      renewal_target_date: d.renewal_target_date,
      days_to_renewal: daysUntil(d.renewal_target_date),
      amount: d.amount ?? null,
      currency: d.currency,
      task_id: task?.id || null,
      task_due_date: task?.due_date || null,
      task_status: task?.status || null,
      escalation_state: task?.escalation_state || null,
      assigned_user_id: task?.assigned_user_id || null,
      assigned_user_name: assignee?.name || null,
      notes: d.notes,
    };
  });

  // 2) Overdue follow-ups — open tasks past due.
  const overdueDealsByTaskId = new Map<string, TaskJoinRow>();
  const { data: overdueTasks, error: overdueErr } = await supa
    .from("deal_tasks")
    .select("id, deal_id, due_date, status, escalation_state, assigned_user_id, deals(id, deal_name, end_date, renewal_target_date, amount, currency, notes, account_id, accounts(canonical_name)), profiles:assigned_user_id(name)")
    .eq("status", "overdue")
    .order("due_date", { ascending: true });
  if (overdueErr) {
    console.warn("[deals-dashboard] overdue followups query error:", overdueErr.message);
    overdueFollowupsError = overdueErr.message;
  } else {
    for (const t of (overdueTasks as TaskJoinRow[] | null) || []) {
      overdueDealsByTaskId.set(t.id, t);
    }
  }

  const overdue: DashboardCard[] = Array.from(overdueDealsByTaskId.values())
    .map((t): DashboardCard | null => {
      const dealRow = pickOne(t.deals);
      if (!dealRow) return null;
      const assignee = pickOne(t.profiles);
      return {
        deal_id: dealRow.id,
        deal_name: dealRow.deal_name,
        account_id: dealRow.account_id,
        account_name: pickOne(dealRow.accounts)?.canonical_name || "Unknown",
        end_date: dealRow.end_date,
        renewal_target_date: dealRow.renewal_target_date,
        days_to_renewal: daysUntil(dealRow.renewal_target_date),
        amount: dealRow.amount ?? null,
        currency: dealRow.currency,
        task_id: t.id,
        task_due_date: t.due_date,
        task_status: t.status,
        escalation_state: t.escalation_state,
        assigned_user_id: t.assigned_user_id,
        assigned_user_name: assignee?.name || null,
        notes: dealRow.notes,
      };
    })
    .filter((c): c is DashboardCard => c !== null);

  // 3) Escalations — open tasks with escalation_state = 'aged'.
  const { data: agedTasks, error: agedErr } = await supa
    .from("deal_tasks")
    .select("id, deal_id, due_date, status, escalation_state, assigned_user_id, deals(id, deal_name, end_date, renewal_target_date, amount, currency, notes, account_id, accounts(canonical_name)), profiles:assigned_user_id(name)")
    .eq("escalation_state", "aged")
    .neq("status", "done");
  if (agedErr) {
    console.warn("[deals-dashboard] escalations query error:", agedErr.message);
    escalationsError = agedErr.message;
  }

  const escalations: DashboardCard[] = (agedErr ? [] : (agedTasks as TaskJoinRow[] | null) || [])
    .map((t): DashboardCard | null => {
      const dealRow = pickOne(t.deals);
      if (!dealRow) return null;
      const assignee = pickOne(t.profiles);
      return {
        deal_id: dealRow.id,
        deal_name: dealRow.deal_name,
        account_id: dealRow.account_id,
        account_name: pickOne(dealRow.accounts)?.canonical_name || "Unknown",
        end_date: dealRow.end_date,
        renewal_target_date: dealRow.renewal_target_date,
        days_to_renewal: daysUntil(dealRow.renewal_target_date),
        amount: dealRow.amount ?? null,
        currency: dealRow.currency,
        task_id: t.id,
        task_due_date: t.due_date,
        task_status: t.status,
        escalation_state: t.escalation_state,
        assigned_user_id: t.assigned_user_id,
        assigned_user_name: assignee?.name || null,
        notes: dealRow.notes,
      };
    })
    .filter((c): c is DashboardCard => c !== null);

  return NextResponse.json({
    upcoming_renewals: upcoming,
    upcoming_renewals_error: upcomingRenewalsError,
    overdue_followups: overdue,
    overdue_followups_error: overdueFollowupsError,
    escalations,
    escalations_error: escalationsError,
    generated_at: new Date().toISOString(),
  });
}
