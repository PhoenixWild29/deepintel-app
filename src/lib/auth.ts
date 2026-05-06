// Server-side Supabase Auth helpers (B4b).
//
// Replaces the demo-cookie path with @supabase/ssr's createServerClient.
// Routes resolve the current persona via getSessionPersona(), which:
//   1. Calls supabase.auth.getUser() — verifies the JWT server-side
//      (NOT getSession() which only reads the cookie).
//   2. Reads persona_id from user.app_metadata (server-controlled, not
//      user-editable). Codex's security tightener — the user_metadata
//      field is mutable by the user themselves and would create a
//      privilege-escalation footgun if used for authorization.
//   3. Validates against the closed PersonaId union; anything else
//      returns null.

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { isPersonaId } from "./personas";
import type { PersonaId } from "@/types";

export async function createSupabaseServerClient() {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          // In Server Components, cookieStore.set() throws — that's
          // fine, the middleware handles cookie refresh. We swallow the
          // error so the auth lookup can still succeed for read-only
          // contexts.
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // expected in RSC contexts
          }
        },
      },
    }
  );
}

/**
 * Returns the authenticated persona ID for the current request, or null
 * if there is no valid session. Resolves from app_metadata.persona_id
 * (server-controlled), validated against the PersonaId union.
 */
export async function getSessionPersona(): Promise<PersonaId | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) return null;
  const meta = data.user.app_metadata as Record<string, unknown> | null | undefined;
  const persona = meta?.persona_id;
  return isPersonaId(persona) ? persona : null;
}
