// GET /api/briefing/:userId
// Returns the personalized briefing for one persona for today.
//
// Resolution order:
// 1. If a briefings row exists for (userId, today's UTC date) AND the
//    cron has populated morning_brief / top_three_ids / section_ids,
//    render from that stored set. Brief and cards reference identical
//    items — no mismatch.
// 2. Otherwise (cron hasn't run yet today, or persisted row is empty),
//    fall back to live computation from the items table. Brief is null.

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getServiceClient } from "@/lib/supabase";
import { computeBriefingForPersona, utcDateString } from "@/lib/briefing-compute";
import { getSalesContextBulk } from "@/lib/sales-context";
import { SESSION_COOKIE, isDemoUserId } from "@/lib/auth-demo";
import type { Item, PersonaId } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface BriefingRow {
  user_id: string;
  date: string;
  top_three_ids: string[] | null;
  section_ids: Record<string, string[]> | null;
  morning_brief: string | null;
  generated_at: string;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ userId: string }> }
) {
  const { userId: urlUserId } = await params;

  // Demo gate: trust the session cookie, not the URL.
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE)?.value;
  if (!session || !isDemoUserId(session)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (urlUserId !== session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const userId = session as PersonaId;
  const supa = getServiceClient();

  // 1. Try the stored briefing for today's UTC date.
  const today = utcDateString();
  const { data: briefingRow } = await supa
    .from("briefings")
    .select("*")
    .eq("user_id", userId)
    .eq("date", today)
    .maybeSingle();
  const stored = briefingRow as BriefingRow | null;

  if (stored?.top_three_ids && stored.top_three_ids.length > 0) {
    return await renderFromStored(supa, userId, stored);
  }

  // 2. Fall back to live computation (cron hasn't yet generated for today).
  return await renderFromLive(userId);
}

async function renderFromStored(
  supa: ReturnType<typeof getServiceClient>,
  userId: PersonaId,
  stored: BriefingRow
) {
  const { data: profile } = await supa
    .from("profiles")
    .select("user_id, name, role")
    .eq("user_id", userId)
    .single();
  if (!profile) return NextResponse.json({ error: "profile not found" }, { status: 404 });

  const allIds = [
    ...(stored.top_three_ids || []),
    ...Object.values(stored.section_ids || {}).flat(),
  ];
  if (allIds.length === 0) {
    return NextResponse.json({
      user: { id: profile.user_id, name: profile.name, role: profile.role },
      generated_at: stored.generated_at,
      morning_brief: stored.morning_brief,
      top_three: [],
      sections: {},
      total_items: 0,
    });
  }

  // Chunk the IN query — same PostgREST URL-length workaround used in
  // the reasoner's dedup pre-check.
  const itemsById = new Map<string, Item>();
  const CHUNK = 50;
  for (let i = 0; i < allIds.length; i += CHUNK) {
    const chunk = allIds.slice(i, i + CHUNK);
    const { data, error } = await supa.from("items").select("*").in("id", chunk);
    if (error) {
      console.warn(`[briefing] stored render IN chunk ${i}: ${error.message}`);
      continue;
    }
    for (const it of (data as Item[] | null) || []) {
      itemsById.set(it.id, it);
    }
  }

  const top_three: Item[] = (stored.top_three_ids || [])
    .map((id) => itemsById.get(id))
    .filter((x): x is Item => Boolean(x));

  const sections: Record<string, Item[]> = {};
  for (const [k, ids] of Object.entries(stored.section_ids || {})) {
    sections[k] = ids
      .map((id) => itemsById.get(id))
      .filter((x): x is Item => Boolean(x));
  }

  const allRenderedIds = [
    ...top_three.map((i) => i.id),
    ...Object.values(sections).flatMap((arr) => arr.map((i) => i.id)),
  ];
  const sales_context = await getSalesContextBulk(allRenderedIds, supa);

  return NextResponse.json({
    user: { id: profile.user_id, name: profile.name, role: profile.role },
    generated_at: stored.generated_at,
    morning_brief: stored.morning_brief,
    top_three,
    sections,
    sales_context,
    total_items: top_three.length + Object.values(sections).reduce((acc, arr) => acc + arr.length, 0),
    source: "stored",
  });
}

async function renderFromLive(userId: PersonaId) {
  const result = await computeBriefingForPersona(userId);
  if (!result) return NextResponse.json({ error: "profile not found" }, { status: 404 });
  const { profile, computed } = result;
  const supa = getServiceClient();
  const allRenderedIds = [
    ...computed.top_three.map((i) => i.id),
    ...Object.values(computed.sections).flatMap((arr) => arr.map((i) => i.id)),
  ];
  const sales_context = await getSalesContextBulk(allRenderedIds, supa);
  return NextResponse.json({
    user: { id: profile.user_id, name: profile.name, role: profile.role },
    generated_at: new Date().toISOString(),
    morning_brief: null,
    top_three: computed.top_three,
    sections: computed.sections,
    sales_context,
    total_items: computed.ordered_items.length,
    source: "live",
  });
}
