// /people-admin - Order 6 P6-3.

import Link from "next/link";
import { redirect } from "next/navigation";

import PeopleAdmin, {
  type PeopleAdminPersonRow,
  type PeopleAdminQueueRow,
} from "@/components/PeopleAdmin";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const dynamic = "force-dynamic";

function ForbiddenView() {
  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-12">
      <div className="max-w-2xl mx-auto bg-stadium-panel border border-stadium-border rounded-2xl p-8">
        <h1 className="font-display text-3xl tracking-wide text-white mb-3">
          ADMIN ONLY
        </h1>
        <p className="text-sm text-stadium-text/70 mb-6">
          The People Admin surface is restricted to admin-role personas.
        </p>
        <Link
          href="/"
          className="inline-flex items-center text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10 transition-colors"
        >
          Back to DeepIntel
        </Link>
      </div>
    </main>
  );
}

async function listInitialQueue(): Promise<PeopleAdminQueueRow[]> {
  const supa = getServiceClient();
  const { data, error } = await supa
    .from("relationship_review_queue")
    .select(
      `
      *,
      item:items!source_item_id(headline, source_name, source_category, published_at),
      candidate_person:account_people!candidate_person_id(full_name, title, current_title),
      subject_person:account_people!candidate_subject_person_id(full_name, title, current_title),
      object_person:account_people!candidate_object_person_id(full_name, title, current_title),
      object_account:accounts!candidate_object_account_id(canonical_name),
      object_brand:brands!candidate_object_brand_id(canonical_name),
      object_property:properties!candidate_object_property_id(canonical_name)
    `
    )
    .eq("review_status", "pending")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data as PeopleAdminQueueRow[] | null) ?? [];
}

async function listInitialPeople(): Promise<PeopleAdminPersonRow[]> {
  const supa = getServiceClient();
  const { data, error } = await supa
    .from("account_people")
    .select("*, account:accounts!account_id(canonical_name)")
    .eq("is_deleted", false)
    .eq("profile_status", "canonical")
    .order("full_name", { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data as PeopleAdminPersonRow[] | null) ?? [];
}

export default async function PeopleAdminPage() {
  const persona = await getSessionPersona();
  if (!persona) {
    redirect("/login");
  }
  if (!isStrategyAdmin(persona)) {
    return <ForbiddenView />;
  }

  let initialQueue: PeopleAdminQueueRow[] = [];
  let initialPeople: PeopleAdminPersonRow[] = [];
  try {
    initialQueue = await listInitialQueue();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[people_admin_page] listInitialQueue failed:", msg);
  }
  try {
    initialPeople = await listInitialPeople();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[people_admin_page] listInitialPeople failed:", msg);
  }

  return (
    <PeopleAdmin
      persona={persona}
      initialQueue={initialQueue}
      initialPeople={initialPeople}
    />
  );
}
