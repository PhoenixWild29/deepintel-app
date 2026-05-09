// /strategy-admin — SD-2 admin page.
//
// Server-rendered. Enforces the admin role gate before mounting any
// client UI: non-admins see a forbidden view (no client component
// loaded), admins get the StrategyAdmin form pre-populated with the
// current approved row's input columns.
//
// Codex SD-2 review note: this page does NOT return an HTTP 403
// status header — the App Router's default page.tsx returns 200 with
// the rendered body. Security is enforced because the StrategyAdmin
// client component (which holds the form + submit logic) is never
// mounted for non-admins. The route handler at
// /api/strategy-admin/draft does enforce a real 403 status because
// that path can do meaningful damage if bypassed.

import { redirect } from "next/navigation";
import Link from "next/link";

import StrategyAdmin from "@/components/StrategyAdmin";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin, isStrategyReviewer } from "@/lib/strategy-roles";
import { getCurrentApprovedVersion } from "@/lib/strategy-versions-store";

export const dynamic = "force-dynamic";

const SEED_PLACEHOLDER =
  "(seeded from Plan extract -- original inputs not preserved)";

function withoutPlaceholder(value: string | null): string | null {
  if (value === null) return null;
  return value.trim() === SEED_PLACEHOLDER ? null : value;
}

function ForbiddenView() {
  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-12">
      <div className="max-w-2xl mx-auto bg-stadium-panel border border-stadium-border rounded-2xl p-8">
        <h1 className="font-display text-3xl tracking-wide text-white mb-3">
          ADMIN OR REVIEWER ONLY
        </h1>
        <p className="text-sm text-stadium-text/70 mb-6">
          The Strategy Admin surface is restricted to admin and reviewer
          personas. Admins edit and submit drafts; reviewers approve or set
          canonical versions.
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

export default async function StrategyAdminPage() {
  const persona = await getSessionPersona();
  if (!persona) {
    redirect("/login");
  }
  const isAdmin = isStrategyAdmin(persona);
  const isReviewer = isStrategyReviewer(persona);
  if (!isAdmin && !isReviewer) {
    return <ForbiddenView />;
  }

  // Pre-fill the form with the current approved row's input_* values.
  // The seed placeholder is detected and rendered as empty so the
  // admin starts from a clean slate (Codex SD-2 #2 — the placeholder
  // is also rejected server-side if it ever reaches the route).
  const approved = await getCurrentApprovedVersion();
  if (!approved) {
    return (
      <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-12">
        <div className="max-w-2xl mx-auto bg-stadium-panel border border-stadium-border rounded-2xl p-8">
          <h1 className="font-display text-3xl tracking-wide text-white mb-3">
            STRATEGY ADMIN
          </h1>
          <p className="text-sm text-red-300">
            No canonical strategy version exists. Run the SD-1 migration in
            Supabase to seed v0.1 before submitting drafts.
          </p>
        </div>
      </main>
    );
  }

  const initialInputs = {
    certifications: withoutPlaceholder(approved.input_certifications),
    locations: withoutPlaceholder(approved.input_locations),
    capabilities: withoutPlaceholder(approved.input_capabilities),
    tech_stack_and_tools: withoutPlaceholder(approved.input_tech_stack_and_tools),
    pricing_including_surge: withoutPlaceholder(approved.input_pricing_including_surge),
    recruiting_ability: withoutPlaceholder(approved.input_recruiting_ability),
    goals_and_expectations: withoutPlaceholder(approved.input_goals_and_expectations),
  };
  const seedDetected =
    approved.input_certifications?.trim() === SEED_PLACEHOLDER ||
    approved.input_locations?.trim() === SEED_PLACEHOLDER;

  return (
    <StrategyAdmin
      persona={persona}
      isAdmin={isAdmin}
      isReviewer={isReviewer}
      currentVersionNumber={approved.version_number}
      currentVersionId={approved.id}
      initialInputs={initialInputs}
      complianceBoundary={approved.input_compliance_boundary}
      seedDetected={seedDetected}
    />
  );
}
