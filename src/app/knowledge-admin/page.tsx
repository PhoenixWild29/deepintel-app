// /knowledge-admin — Order 4 Path B + acknowledge UI.
//
// Server-rendered. Mirrors the Strategy Admin page's role gate
// posture (per Spec_Order_4 §4: "the knowledge ingest route lives
// behind the same role gate as Strategy Admin and surfaces as a
// sibling page"). isStrategyAdmin is the role helper; if a future
// version splits knowledge-admin from strategy-admin we'd add a
// separate isKnowledgeAdmin helper, but v0.1 of this layer shares
// the gate.
//
// Non-admins see a forbidden view (route returns 200 with a copy-
// only body, no client component loaded). The /api/knowledge-admin/*
// routes still enforce server-side admin gates on their own.

import { redirect } from "next/navigation";
import Link from "next/link";

import KnowledgeAdmin from "@/components/KnowledgeAdmin";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { listRecentKnowledgeItems } from "@/lib/knowledge-items-store";

export const dynamic = "force-dynamic";

function ForbiddenView() {
  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-12">
      <div className="max-w-2xl mx-auto bg-stadium-panel border border-stadium-border rounded-2xl p-8">
        <h1 className="font-display text-3xl tracking-wide text-white mb-3">
          ADMIN ONLY
        </h1>
        <p className="text-sm text-stadium-text/70 mb-6">
          The Knowledge Admin surface is restricted to admin-role
          personas. Sign in as the admin user to ingest reference
          content and acknowledge canonical rows.
        </p>
        <Link
          href="/"
          className="inline-flex items-center text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
        >
          ← Back to DeepIntel
        </Link>
      </div>
    </main>
  );
}

export default async function KnowledgeAdminPage() {
  const persona = await getSessionPersona();
  if (!persona) {
    redirect("/login");
  }
  if (!isStrategyAdmin(persona)) {
    return <ForbiddenView />;
  }

  // Hydrate the recent list so the client component doesn't need to
  // fetch on mount. Failures here log + render an empty list rather
  // than failing the whole page — the ingest form still works.
  let recent: Awaited<ReturnType<typeof listRecentKnowledgeItems>> = [];
  try {
    recent = await listRecentKnowledgeItems(50);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[knowledge_admin_page] recent list failed:`, msg);
  }

  return <KnowledgeAdmin persona={persona} initialRecent={recent} />;
}
