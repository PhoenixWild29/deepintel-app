// Deal-maintenance pure logic. Used by the daily cron and by the
// admin/manual-trigger route.
//
// Business rules (per spec):
//   renewal_target_date = end_date - 180 days
//   Dashboard window     = next 200 days (gives a 20-day buffer so the
//                          UI doesn't pop a new card the moment cron
//                          generates a task)
//   Overdue task         = due_date < today AND completed_at IS NULL
//   Escalation           = open task with last_follow_up_at < today - 14 days
//
// Owner assignment is deterministic:
//   1. If the deal has a source_item_id with an item_owner_recommendation,
//      use the recommended_user_id.
//   2. Otherwise fall back to 'dave' (anchor-relationship owner per the
//      system prompt).
// Locked-in via this single function so cron + manual-trigger paths
// can't drift.

import { getServiceClient } from "./supabase";
import type { PersonaId } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

export const RENEWAL_WINDOW_DAYS = 200;          // dashboard display window
export const RENEWAL_BUSINESS_DAYS = 180;        // task generation rule
export const ESCALATION_AGE_DAYS = 14;            // staleness threshold

const DEFAULT_OWNER: PersonaId = "dave";

interface DealRow {
  id: string;
  account_id: string;
  deal_name: string;
  end_date: string | null;
  renewal_target_date: string | null;
  source_item_id: string | null;
  status: string;
}

interface DealTaskRow {
  id: string;
  deal_id: string;
  task_type: string;
  due_date: string;
  completed_at: string | null;
  status: string;
  last_follow_up_at: string | null;
  escalation_state: string | null;
  assigned_user_id: string | null;
}

export interface MaintenanceStats {
  deals_scanned: number;
  tasks_created: number;
  overdue_marked: number;
  escalations: number;
  reminders_inserted: number;
  reminder_events_total: number;
  errors: number;
}

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Deterministic owner assignment for a deal. Locked-in here so any
 * caller (cron, generate-renewal-task route) gets the same answer.
 */
export async function resolveDealOwner(
  deal: { id: string; source_item_id: string | null },
  supa: ServiceClient
): Promise<PersonaId> {
  if (deal.source_item_id) {
    const { data, error } = await supa
      .from("item_owner_recommendations")
      .select("recommended_user_id")
      .eq("item_id", deal.source_item_id)
      .maybeSingle();
    if (!error && data) {
      const rec = (data as { recommended_user_id: PersonaId | null }).recommended_user_id;
      if (rec) return rec;
    }
  }
  return DEFAULT_OWNER;
}

export async function runDealMaintenance(
  supa: ServiceClient = getServiceClient()
): Promise<MaintenanceStats> {
  const stats: MaintenanceStats = {
    deals_scanned: 0,
    tasks_created: 0,
    overdue_marked: 0,
    escalations: 0,
    reminders_inserted: 0,
    reminder_events_total: 0,
    errors: 0,
  };

  const today = todayUtc();
  const window = daysFromNow(RENEWAL_WINDOW_DAYS);

  // ------------------------------------------------------------------
  // 1) Generate renewal_outreach tasks for deals nearing renewal.
  // ------------------------------------------------------------------
  const { data: dealsData, error: dealsErr } = await supa
    .from("deals")
    .select("id, account_id, deal_name, end_date, renewal_target_date, source_item_id, status")
    .eq("status", "active")
    .gte("renewal_target_date", today)
    .lte("renewal_target_date", window);
  if (dealsErr) {
    console.warn("[deal-maintenance] deals fetch error:", dealsErr.message);
    stats.errors++;
  }
  const dueDeals = (dealsData as DealRow[] | null) || [];
  stats.deals_scanned = dueDeals.length;

  for (const deal of dueDeals) {
    if (!deal.renewal_target_date) continue;
    // Skip if there's already an open renewal_outreach task.
    const { data: existing } = await supa
      .from("deal_tasks")
      .select("id")
      .eq("deal_id", deal.id)
      .eq("task_type", "renewal_outreach")
      .eq("status", "open")
      .maybeSingle();
    if (existing) continue;

    const owner = await resolveDealOwner(deal, supa);
    const { data: created, error: createErr } = await supa
      .from("deal_tasks")
      .insert({
        deal_id: deal.id,
        assigned_user_id: owner,
        task_type: "renewal_outreach",
        due_date: deal.renewal_target_date,
        status: "open",
        source: "system",
      })
      .select("id")
      .maybeSingle();
    if (createErr) {
      // The partial unique index can race; treat as already-exists.
      console.warn(`[deal-maintenance] task create race for deal ${deal.id}: ${createErr.message}`);
      continue;
    }
    if (created) {
      stats.tasks_created++;
      // Audit reminder event for the creation.
      const { error: revErr } = await supa.from("reminder_events").insert({
        deal_id: deal.id,
        task_id: (created as { id: string }).id,
        user_id: owner,
        event_type: "renewal_task_created",
        scheduled_for: new Date().toISOString(),
        channel: "in_app",
        status: "sent",
        sent_at: new Date().toISOString(),
      });
      if (revErr) {
        console.warn(`[deal-maintenance] renewal reminder insert error for deal ${deal.id}: ${revErr.message}`);
        stats.errors++;
      } else {
        stats.reminders_inserted++;
      }
    }
  }

  // ------------------------------------------------------------------
  // 2) Mark overdue tasks.
  // ------------------------------------------------------------------
  const { data: overdueRows, error: overdueErr } = await supa
    .from("deal_tasks")
    .select("id, deal_id, assigned_user_id")
    .eq("status", "open")
    .is("completed_at", null)
    .lt("due_date", today);
  if (overdueErr) {
    console.warn("[deal-maintenance] overdue fetch error:", overdueErr.message);
    stats.errors++;
  }
  const overdueIds = ((overdueRows as { id: string; deal_id: string; assigned_user_id: string | null }[] | null) || []);
  for (const row of overdueIds) {
    const { error: updErr } = await supa
      .from("deal_tasks")
      .update({ status: "overdue", updated_at: new Date().toISOString() })
      .eq("id", row.id);
    if (!updErr) {
      stats.overdue_marked++;
      const { error: reminderErr } = await supa.from("reminder_events").insert({
        deal_id: row.deal_id,
        task_id: row.id,
        user_id: row.assigned_user_id,
        event_type: "task_overdue",
        scheduled_for: new Date().toISOString(),
        channel: "in_app",
        status: "sent",
        sent_at: new Date().toISOString(),
      });
      if (reminderErr) {
        console.warn(`[deal-maintenance] overdue reminder insert error for task ${row.id}: ${reminderErr.message}`);
        stats.errors++;
      } else {
        stats.reminders_inserted++;
      }
    }
  }

  // ------------------------------------------------------------------
  // 3) Escalate aged tasks (open, no recent follow-up).
  // ------------------------------------------------------------------
  const ageCutoff = new Date();
  ageCutoff.setUTCDate(ageCutoff.getUTCDate() - ESCALATION_AGE_DAYS);
  const ageIso = ageCutoff.toISOString();

  const { data: agedRows, error: agedErr } = await supa
    .from("deal_tasks")
    .select("id, deal_id, assigned_user_id, last_follow_up_at, escalation_state, created_at")
    .eq("status", "open")
    .neq("escalation_state", "aged");
  if (agedErr) {
    console.warn("[deal-maintenance] aged task fetch error:", agedErr.message);
    stats.errors++;
  }
  const aged = (agedRows as DealTaskRow[] | null) || [];
  for (const t of aged) {
    const lastTouch = t.last_follow_up_at || (t as DealTaskRow & { created_at?: string }).created_at;
    if (!lastTouch || lastTouch >= ageIso) continue;
    const { error: updErr } = await supa
      .from("deal_tasks")
      .update({ escalation_state: "aged", updated_at: new Date().toISOString() })
      .eq("id", t.id);
    if (!updErr) {
      stats.escalations++;
      const { error: reminderErr } = await supa.from("reminder_events").insert({
        deal_id: t.deal_id,
        task_id: t.id,
        user_id: t.assigned_user_id,
        event_type: "task_escalated_aged",
        scheduled_for: new Date().toISOString(),
        channel: "in_app",
        status: "sent",
        sent_at: new Date().toISOString(),
      });
      if (reminderErr) {
        console.warn(`[deal-maintenance] escalation reminder insert error for task ${t.id}: ${reminderErr.message}`);
        stats.errors++;
      } else {
        stats.reminders_inserted++;
      }
    }
  }

  // ------------------------------------------------------------------
  // 4) Total reminder_events count for visibility on growth.
  //
  // TODO(governance / PR-8): once retention policy is decided (e.g.
  // archive events older than 365 days), add the deletion pass here and
  // log both the new total and the rows pruned. For v0.1 we just surface
  // the total so unbounded growth is visible in cron logs.
  // ------------------------------------------------------------------
  const { count, error: countErr } = await supa
    .from("reminder_events")
    .select("*", { count: "exact", head: true });
  if (!countErr && typeof count === "number") {
    stats.reminder_events_total = count;
  }

  return stats;
}
