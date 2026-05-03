// Demo-grade authentication. Hardcoded credentials for the four
// SportsBiz personas, used purely for stakeholder-demo gating so each
// persona only sees their own briefing. NOT real auth — there is no
// proprietary data behind this gate, no session encryption, and no
// production user system. When this app moves to real users, replace
// with Supabase Auth (B4 in the playbook).

export const DEMO_USERS: Record<string, { password: string; name: string; role: string }> = {
  steve: { password: "steve2026", name: "Steve Feuerstein", role: "Founder / CEO" },
  dave: { password: "dave2026", name: "Dave Whorton", role: "CMO / Founding Partner" },
  sarah: { password: "sarah2026", name: "Sarah Chen", role: "Account Manager — Wells Fargo" },
  jason: { password: "jason2026", name: "Jason Sroka", role: "Chief AI Officer" },
};

export type DemoUserId = keyof typeof DEMO_USERS;

export function isDemoUserId(id: string): id is DemoUserId {
  return Object.prototype.hasOwnProperty.call(DEMO_USERS, id);
}

export function validateCredentials(username: string, password: string): boolean {
  const u = username.trim().toLowerCase();
  if (!isDemoUserId(u)) return false;
  return DEMO_USERS[u].password === password;
}

export const SESSION_COOKIE = "di_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
