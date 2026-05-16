// /entity-admin — Order 5 BP-3.
//
// Admin curation surface for the Brand / Property / Sponsorship entity
// layer. Three tabs:
//   - Review Queue: hydrated pending resolver decisions; admin approves
//     or rejects each. Items with candidate_new_brand_name (no canonical
//     match) link out to the Brands tab so admin can promote first.
//   - Brands: list + inline create + edit non-deleted brands.
//   - Properties: list + inline create + edit non-deleted properties.
//
// Role gate mirrors Strategy Admin / Knowledge Admin (Spec §3 admin-
// curated only). The server routes re-enforce; this page is the UX
// surface.

import { redirect } from "next/navigation";
import Link from "next/link";

import EntityAdmin from "@/components/EntityAdmin";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  listBrands,
  listProperties,
  listReviewQueue,
} from "@/lib/brand-property-store";

export const dynamic = "force-dynamic";

function ForbiddenView() {
  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-12">
      <div className="max-w-2xl mx-auto bg-stadium-panel border border-stadium-border rounded-2xl p-8">
        <h1 className="font-display text-3xl tracking-wide text-white mb-3">
          ADMIN ONLY
        </h1>
        <p className="text-sm text-stadium-text/70 mb-6">
          The Entity Admin surface is restricted to admin-role personas.
          Sign in as the admin user to curate Brand, Property, and
          Sponsorship records and resolve the resolver review queue.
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

export default async function EntityAdminPage() {
  const persona = await getSessionPersona();
  if (!persona) {
    redirect("/login");
  }
  if (!isStrategyAdmin(persona)) {
    return <ForbiddenView />;
  }

  // Hydrate initial server-side state so the client component renders
  // with content on first paint. Each fetch is independently fail-soft:
  // a failure on one tab's data doesn't break the page.
  let initialBrands: Awaited<ReturnType<typeof listBrands>> = [];
  let initialProperties: Awaited<ReturnType<typeof listProperties>> = [];
  let initialQueue: Awaited<ReturnType<typeof listReviewQueue>> = [];
  try {
    initialBrands = await listBrands();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[entity_admin_page] listBrands failed:`, msg);
  }
  try {
    initialProperties = await listProperties();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[entity_admin_page] listProperties failed:`, msg);
  }
  try {
    initialQueue = await listReviewQueue("pending");
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[entity_admin_page] listReviewQueue failed:`, msg);
  }

  return (
    <EntityAdmin
      persona={persona}
      initialBrands={initialBrands}
      initialProperties={initialProperties}
      initialQueue={initialQueue}
    />
  );
}
