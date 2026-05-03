// Demo-grade auth gate. Redirects unauthenticated users to /login for any
// non-public route. Public routes:
//   /login (the form itself)
//   /api/auth/login + /api/auth/logout (so the form can talk to them)
//   /api/cron/* (Vercel Cron uses CRON_SECRET, not session cookie)
//   /api/admin/* (admin curl ops use CRON_SECRET, not session cookie)
//   /_next/* + /favicon.ico (Next.js assets)

import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, isDemoUserId } from "@/lib/auth-demo";

const PUBLIC_API_PREFIXES = ["/api/auth/", "/api/cron/", "/api/admin/"];

export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;

  // Allow public API routes (auth + cron + admin all use their own auth schemes).
  if (PUBLIC_API_PREFIXES.some((p) => path.startsWith(p))) {
    return NextResponse.next();
  }

  // Allow the login page itself.
  if (path === "/login") return NextResponse.next();

  const session = req.cookies.get(SESSION_COOKIE)?.value;
  const authed = session && isDemoUserId(session);

  if (!authed) {
    if (path.startsWith("/api/")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  // Run on every path except static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
