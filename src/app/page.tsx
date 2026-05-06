import { redirect } from "next/navigation";
import DeepIntelApp from "@/components/DeepIntelApp";
import { getSessionPersona } from "@/lib/auth";
import { PERSONAS } from "@/lib/personas";

export const dynamic = "force-dynamic";

export default async function Page() {
  // Middleware should have redirected already if no session, but defend
  // here too — middleware can be bypassed in some Next 15 edge cases.
  const persona = await getSessionPersona();
  if (!persona) {
    redirect("/login");
  }
  const profile = PERSONAS[persona];
  return <DeepIntelApp userId={persona} userName={profile.name} userRole={profile.role} />;
}
