import { redirect } from "next/navigation";
import DeepIntelApp from "@/components/DeepIntelApp";
import { getSessionPersona } from "@/lib/auth";
import { PERSONAS } from "@/lib/personas";
import { isStrategyAdmin, isStrategyReviewer } from "@/lib/strategy-roles";

export const dynamic = "force-dynamic";

export default async function Page() {
  // Middleware should have redirected already if no session, but defend
  // here too — middleware can be bypassed in some Next 15 edge cases.
  const persona = await getSessionPersona();
  if (!persona) {
    redirect("/login");
  }
  const profile = PERSONAS[persona];
  // Mirror the /strategy-admin server gate (admin OR reviewer can land
  // on that page). Computed server-side so the role helpers stay out
  // of the client bundle. Client-side use is best-effort UX only —
  // /strategy-admin enforces the real gate again on its own request.
  const canSeeStrategyAdmin = isStrategyAdmin(persona) || isStrategyReviewer(persona);
  // Knowledge Admin (Spec_Order_4 §4) shares the admin-role gate but
  // not the reviewer gate. Same client-best-effort caveat: the
  // /knowledge-admin page and /api/knowledge-admin/* routes
  // re-enforce server-side.
  const canSeeKnowledgeAdmin = isStrategyAdmin(persona);
  // Entity Admin (Spec_Order_5 §3 admin-curated only) also gates on
  // isStrategyAdmin. /entity-admin and /api/entity-admin/* re-enforce.
  const canSeeEntityAdmin = isStrategyAdmin(persona);
  // People Admin (Spec_Order_6 §8 D6) is admin-only; reviewers can
  // read/flag later but cannot approve canonical people or relationships.
  const canSeePeopleAdmin = isStrategyAdmin(persona);
  return (
    <DeepIntelApp
      userId={persona}
      userName={profile.name}
      userRole={profile.role}
      canSeeStrategyAdmin={canSeeStrategyAdmin}
      canSeeKnowledgeAdmin={canSeeKnowledgeAdmin}
      canSeeEntityAdmin={canSeeEntityAdmin}
      canSeePeopleAdmin={canSeePeopleAdmin}
    />
  );
}
