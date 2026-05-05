// GET /api/admin/owner-overrides
// Lists every owner override the system has learned. Bearer
// CRON_SECRET. Useful for inspecting what the feedback loop has
// produced — e.g. "for Wells Fargo, users have voted Sarah 3 times".

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface OverrideRow {
  id: string;
  account_id: string;
  recommended_user_id: string | null;
  corrected_user_id: string;
  votes_count: number;
  first_voted_at: string;
  last_voted_at: string;
  accounts: { canonical_name: string }[] | { canonical_name: string } | null;
}

function pickName(field: OverrideRow["accounts"]): string | null {
  if (!field) return null;
  return Array.isArray(field) ? field[0]?.canonical_name ?? null : field.canonical_name ?? null;
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  const expected = `Bearer ${process.env.CRON_SECRET}`;
  if (process.env.CRON_SECRET && auth !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const supa = getServiceClient();
  const { data, error } = await supa
    .from("owner_overrides")
    .select("id, account_id, recommended_user_id, corrected_user_id, votes_count, first_voted_at, last_voted_at, accounts(canonical_name)")
    .order("votes_count", { ascending: false })
    .order("last_voted_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const overrides = ((data as OverrideRow[] | null) || []).map((r) => ({
    id: r.id,
    account_id: r.account_id,
    account_name: pickName(r.accounts),
    recommended_user_id: r.recommended_user_id,
    corrected_user_id: r.corrected_user_id,
    votes_count: r.votes_count,
    first_voted_at: r.first_voted_at,
    last_voted_at: r.last_voted_at,
  }));

  return NextResponse.json({ ok: true, count: overrides.length, overrides });
}
