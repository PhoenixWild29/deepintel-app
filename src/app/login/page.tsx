"use client";

import { useState } from "react";

const DEMO_ACCOUNTS = [
  { id: "steve",  password: "steve2026",  name: "Steve Feuerstein", role: "Founder / CEO",                 initials: "SF", color: "bg-gradient-to-br from-indigo-500 to-violet-600" },
  { id: "dave",   password: "dave2026",   name: "Dave Whorton",     role: "CMO / Founding Partner",        initials: "DW", color: "bg-gradient-to-br from-emerald-500 to-teal-600" },
  { id: "sarah",  password: "sarah2026",  name: "Sarah Chen",       role: "Account Manager — Wells Fargo", initials: "SC", color: "bg-gradient-to-br from-amber-500 to-orange-500" },
  { id: "jason",  password: "jason2026",  name: "Jason Sroka",      role: "Chief AI Officer",              initials: "JS", color: "bg-gradient-to-br from-rose-500 to-pink-600" },
  { id: "ryan",   password: "ryan2026",   name: "Ryan Kooser",     role: "Sales Lead",                    initials: "RK", color: "bg-gradient-to-br from-blue-500 to-cyan-600" },
  { id: "michael", password: "michael2026", name: "Michael Robichaud", role: "Sales, Golf and Premium Events", initials: "MR", color: "bg-gradient-to-br from-lime-500 to-emerald-600" },
];

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error || "Login failed");
        return;
      }
      window.location.href = "/";
    } finally {
      setSubmitting(false);
    }
  };

  const quickLogin = async (u: string, p: string) => {
    setUsername(u);
    setPassword(p);
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: u, password: p }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error || "Login failed");
        return;
      }
      window.location.href = "/";
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-2xl space-y-6">
        <div className="text-center">
          <div className="inline-flex items-center gap-3 mb-3">
            <div className="w-12 h-12 rounded-lg bg-gradient-to-br from-accent-blue to-cyan-500 flex items-center justify-center font-display text-lg text-stadium-bg shadow-[0_0_24px_rgba(0,180,216,0.5)]">DI</div>
            <div className="text-left">
              <div className="font-display text-2xl tracking-wider text-white leading-tight">DEEPINTEL</div>
              <div className="text-[10px] uppercase tracking-widest text-accent-gold leading-tight">SportsBiz · v0.1</div>
            </div>
          </div>
          <h1 className="font-display text-3xl tracking-wide text-white mt-4">SIGN IN</h1>
          <p className="text-sm text-stadium-text/70 mt-2">Choose a persona below or enter credentials manually.</p>
        </div>

        <div className="bg-stadium-panel border border-stadium-border rounded-2xl p-6 space-y-4">
          <div className="text-[10px] font-display tracking-widest text-accent-blue mb-2">QUICK LOGIN — DEMO ACCOUNTS</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => quickLogin(a.id, a.password)}
                disabled={submitting}
                className="flex items-center gap-3 p-3 rounded-lg bg-stadium-bg/60 border border-stadium-border hover:border-accent-blue/50 hover:bg-stadium-panelHover transition-all text-left disabled:opacity-50"
              >
                <span className={`w-10 h-10 rounded-full ${a.color} text-white text-sm font-bold flex items-center justify-center shadow-sm flex-shrink-0`}>{a.initials}</span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white leading-tight truncate">{a.name}</div>
                  <div className="text-[10px] uppercase tracking-wider text-stadium-muted leading-tight truncate">{a.role}</div>
                  <div className="text-[10px] text-accent-blue/80 font-mono mt-0.5">{a.id} / {a.password}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="bg-stadium-panel border border-stadium-border rounded-2xl p-6">
          <div className="text-[10px] font-display tracking-widest text-stadium-muted mb-3">OR LOG IN MANUALLY</div>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-stadium-muted mb-1">Username</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                className="w-full px-3 py-2 bg-stadium-bg border border-stadium-border rounded-lg text-white placeholder:text-stadium-muted focus:outline-none focus:ring-1 focus:ring-accent-blue/60 focus:border-accent-blue/60"
                placeholder="steve"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-stadium-muted mb-1">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                className="w-full px-3 py-2 bg-stadium-bg border border-stadium-border rounded-lg text-white placeholder:text-stadium-muted focus:outline-none focus:ring-1 focus:ring-accent-blue/60 focus:border-accent-blue/60"
                placeholder="••••••••"
              />
            </div>
            {error && <div className="text-xs text-red-400">{error}</div>}
            <button
              type="submit"
              disabled={submitting || !username || !password}
              className="w-full mt-2 px-4 py-2.5 bg-accent-blue text-stadium-bg rounded-lg font-display tracking-widest text-sm hover:bg-cyan-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-[0_0_12px_rgba(0,180,216,0.3)]"
            >
              {submitting ? "SIGNING IN…" : "SIGN IN"}
            </button>
          </form>
        </div>

        <div className="text-center text-[10px] uppercase tracking-widest text-stadium-muted">
          Demo build · Credentials are public convenience values · Backed by real Supabase Auth
        </div>
      </div>
    </div>
  );
}
