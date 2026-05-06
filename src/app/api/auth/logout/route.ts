// POST /api/auth/logout — clears the Supabase session cookies and any
// lingering legacy demo cookie.

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LEGACY_DEMO_COOKIE = "di_session";

export async function POST() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  const res = NextResponse.json({ ok: true });
  // Clear any stale demo cookie left over from before B4b.
  res.cookies.set(LEGACY_DEMO_COOKIE, "", { maxAge: 0, path: "/" });
  return res;
}
