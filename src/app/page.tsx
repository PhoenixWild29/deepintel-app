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
  return (
    <DeepIntelApp
      userId={persona}
      userName={profile.name}
      userRole={profile.role}
      canSeeStrategyAdmin={canSeeStrategyAdmin}
    />
  );
}
