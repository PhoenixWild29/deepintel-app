import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import DeepIntelApp from "@/components/DeepIntelApp";
import { SESSION_COOKIE, isDemoUserId, DEMO_USERS } from "@/lib/auth-demo";

export const dynamic = "force-dynamic";

export default async function Page() {
  // Middleware should have redirected already if no session, but defend
  // here too — middleware can be bypassed in some Next 15 edge cases.
  const cookieStore = await cookies();
  const session = cookieStore.get(SESSION_COOKIE)?.value;
  if (!session || !isDemoUserId(session)) {
    redirect("/login");
  }
  const profile = DEMO_USERS[session];
  return <DeepIntelApp userId={session} userName={profile.name} userRole={profile.role} />;
}
