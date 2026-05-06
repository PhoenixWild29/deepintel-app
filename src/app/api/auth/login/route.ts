// POST /api/auth/login { username, password }
//
// B4b: real Supabase Auth replaces the demo cookie. The login form
// still posts username (= persona id like "steve") + password for UX
// continuity. Server-side we translate persona id → email, call
// supabase.auth.signInWithPassword, and validate that the signed-in
// user's app_metadata.persona_id matches the requested persona before
// returning success.
//
// The persona-mismatch check (Codex tightener) prevents an
// auth-record misconfiguration from letting one persona log in under
// another's quick-login card.

import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/auth";
import { isPersonaId, getEmailForPersona } from "@/lib/personas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const LEGACY_DEMO_COOKIE = "di_session";

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const username = String(body.username || "").trim().toLowerCase();
  const password = String(body.password || "");

  if (!isPersonaId(username) || !password) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  const email = getEmailForPersona(username);
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error || !data?.user) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  // Persona-mismatch guard: the signed-in user's app_metadata MUST
  // claim the same persona_id the form submitted. Defense against
  // accidentally-rotated auth records or seed-script drift.
  const meta = data.user.app_metadata as Record<string, unknown> | null | undefined;
  const claimedPersona = meta?.persona_id;
  if (claimedPersona !== username) {
    await supabase.auth.signOut();
    console.warn(
      `[auth/login] persona mismatch: form="${username}" app_metadata="${String(claimedPersona)}"`
    );
    return NextResponse.json({ error: "Persona mismatch" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true, persona_id: username });
  // Belt-and-suspenders: clear the legacy demo cookie if a stale value
  // is hanging around from a previous version of the app.
  res.cookies.set(LEGACY_DEMO_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
