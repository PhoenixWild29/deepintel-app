// POST /api/auth/logout — clears the session cookie.

import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth-demo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { maxAge: 0, path: "/" });
  return res;
}
