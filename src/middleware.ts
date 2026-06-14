// B4b auth gate. Replaces the unsigned di_session cookie with real
// Supabase Auth sessions verified server-side via @supabase/ssr.
//
// Public routes:
//   /login (the form itself)
//   /api/auth/* (login + logout endpoints)
//   /api/cron/* (Vercel Cron + manual cron triggers — Bearer CRON_SECRET)
//   /api/admin/* (admin curl ops — Bearer CRON_SECRET)
//   /api/health (exact path only — minimal cron freshness for uptime monitors)
//   /_next/* + /favicon.ico (Next.js assets)
//
// Note: cron/admin routes are marked public to *session* auth only.
// Each route still enforces its own Bearer CRON_SECRET gate; that has
// not changed.

import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";

const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/cron/", "/api/admin/"];

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // Allow public routes through without checking the session.
  if (PUBLIC_API_PREFIXES.some((p) => path.startsWith(p))) {
    return NextResponse.next({ request: req });
  }
  // Exact-path bypass (NOT a startsWith prefix) so the public health
  // endpoint can't accidentally expose a future /api/health-admin route.
  if (path === "/api/health") {
    return NextResponse.next({ request: req });
  }
  if (path === "/login") {
    return NextResponse.next({ request: req });
  }

  // Build a mutable response so the SSR client can write refreshed
  // cookies back through us. The setAll callback updates BOTH the
  // request (so the same handler chain reads fresh values) AND the
  // outgoing response (so the browser stores them).
  let response = NextResponse.next({ request: req });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return req.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => {
            req.cookies.set(name, value);
          });
          response = NextResponse.next({ request: req });
          cookiesToSet.forEach(({ name, value, options }) => {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  // getUser() verifies the JWT server-side; getSession() only reads the
  // cookie, which is not enough for an auth gate.
  const { data, error } = await supabase.auth.getUser();
  const authed = !error && !!data?.user;

  if (!authed) {
    // Codex SSR gotcha: getUser() may have written cookie-clear
    // mutations into `response` via setAll (e.g. an expired refresh
    // token gets cleared). If we return a fresh NextResponse here we
    // lose those Set-Cookie headers. Copy them onto the new response
    // so cookie clears actually propagate to the browser.
    let out: NextResponse;
    if (path.startsWith("/api/")) {
      out = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    } else {
      const loginUrl = req.nextUrl.clone();
      loginUrl.pathname = "/login";
      out = NextResponse.redirect(loginUrl);
    }
    for (const c of response.cookies.getAll()) {
      // ResponseCookie shape from NextResponse — set() accepts the
      // same option fields it returns.
      out.cookies.set(c);
    }
    return out;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
