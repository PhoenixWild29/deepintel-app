// POST /api/deals/upsert
// Manual deal entry. Admin-only (Bearer CRON_SECRET). The full-fledged
// "Add Deal" UI is deferred to a v0.2; this route lets us seed and
// edit deals from curl during the demo.
//
// Body:
// {
//   "account_id"?: "uuid",         // either account_id OR account_name
//   "account_name"?: "Wells Fargo",
//   "deal_name": "PGA TOUR Anchor",
//   "deal_type"?: "sponsorship",
//   "status"?: "active",
//   "start_date"?: "YYYY-MM-DD",
//   "end_date"?: "YYYY-MM-DD",
//   "renewal_target_date"?: "YYYY-MM-DD",   // computed if missing
//   "amount"?: 1000000,
//   "currency"?: "USD",
//   "crm_deal_id"?: "hs_12345",
//   "source_item_id"?: "uuid",
//   "notes"?: "..."
// }
//
// Renewal_target_date defaults to end_date - 180 days when not provided
// (locked-in business rule).

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { RENEWAL_BUSINESS_DAYS } from "@/lib/deal-maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface UpsertBody {
  account_id?: string;
  account_name?: string;
  deal_name?: string;
  deal_type?: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  renewal_target_date?: string;
  amount?: number;
  currency?: string;
  crm_deal_id?: string;
  source_item_id?: string;
  notes?: string;
}

function shiftDateString(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as UpsertBody;
  if (!body.deal_name) {
    return NextResponse.json({ error: "deal_name required" }, { status: 400 });
  }

  const supa = getServiceClient();

  // Resolve account.
  let accountId = body.account_id;
  if (!accountId && body.account_name) {
    const { data, error } = await supa
      .from("accounts")
      .select("id")
      .eq("canonical_name", body.account_name)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) {
      return NextResponse.json({ error: `account not found: ${body.account_name}` }, { status: 404 });
    }
    accountId = (data as { id: string }).id;
  }
  if (!accountId) {
    return NextResponse.json({ error: "account_id or account_name required" }, { status: 400 });
  }

  // Compute renewal_target_date if absent and end_date present.
  const renewal =
    body.renewal_target_date ||
    (body.end_date ? shiftDateString(body.end_date, -RENEWAL_BUSINESS_DAYS) : null);

  const row = {
    account_id: accountId,
    deal_name: body.deal_name,
    deal_type: body.deal_type || "sponsorship",
    status: body.status || "active",
    start_date: body.start_date || null,
    end_date: body.end_date || null,
    renewal_target_date: renewal,
    amount: typeof body.amount === "number" ? body.amount : null,
    currency: body.currency || "USD",
    crm_deal_id: body.crm_deal_id || null,
    source_item_id: body.source_item_id || null,
    notes: body.notes || null,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supa
    .from("deals")
    .upsert(row, { onConflict: "account_id,deal_name" })
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("[deals/upsert] error:", error.message);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, deal_id: (data as { id: string } | null)?.id });
}
