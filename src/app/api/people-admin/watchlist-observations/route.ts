import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";
import {
  buildWatchlistQueueRow,
  resolveWatchlistAccount,
  validateCuratedWatchlistInput,
} from "@/lib/curated-watchlist";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Human data entry only. This route never fetches the supplied URL and has no
// browser, LinkedIn, mailbox, scheduler, or background polling integration.
export async function POST(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let input;
  try {
    input = validateCuratedWatchlistInput(await req.json().catch(() => ({})));
  } catch (error: unknown) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 400 });
  }

  const supa = getServiceClient();
  const accounts = await supa.from("accounts").select("id, canonical_name");
  if (accounts.error) return NextResponse.json({ error: accounts.error.message }, { status: 500 });
  const account = resolveWatchlistAccount(input.company, accounts.data ?? []);
  if (!account) {
    return NextResponse.json({ error: "company must resolve uniquely to an existing DeepIntel account" }, { status: 422 });
  }
  const row = buildWatchlistQueueRow(input, account, persona);
  const existing = await supa.from("relationship_review_queue")
    .select("id, review_status")
    .eq("manual_upload_id", row.manual_upload_id)
    .maybeSingle();
  if (existing.error) return NextResponse.json({ error: existing.error.message }, { status: 500 });
  if (existing.data) return NextResponse.json({ entry: existing.data, duplicate: true, source_url_fetched: false });

  const inserted = await supa.from("relationship_review_queue").insert(row).select("id, review_status, created_at").single();
  if (inserted.error) return NextResponse.json({ error: inserted.error.message }, { status: 500 });
  return NextResponse.json({
    entry: inserted.data,
    duplicate: false,
    source_url_fetched: false,
    people_admin_queue: "/people-admin",
  }, { status: 201 });
}
