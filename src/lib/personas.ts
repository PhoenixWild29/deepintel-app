// Persona display + email mapping for the four DeepIntel demo accounts.
//
// After B4b, real auth lives in Supabase Auth. This module is just the
// display map plus the persona-to-email mapping the login API needs
// server-side to translate "steve" -> "steve@deepintel-demo.com".
//
// Demo passwords are public convenience credentials shown on the login
// page. They are NOT stored here — they live in Supabase Auth and are
// rotated via the seed script (scripts/seed-auth-users.mjs), pinned to
// "<persona>2026" for v0.1 demo continuity.

import type { PersonaId } from "@/types";

const VALID_PERSONAS: readonly PersonaId[] = ["steve", "dave", "sarah", "jason"];

export interface PersonaDisplay {
  name: string;
  role: string;
  email: string;
}

export const PERSONAS: Record<PersonaId, PersonaDisplay> = {
  steve: { name: "Steve Feuerstein", role: "Founder / CEO", email: "steve@deepintel-demo.com" },
  dave: { name: "Dave Whorton", role: "CMO / Founding Partner", email: "dave@deepintel-demo.com" },
  sarah: { name: "Sarah Chen", role: "Account Manager — Wells Fargo", email: "sarah@deepintel-demo.com" },
  jason: { name: "Jason Sroka", role: "Chief AI Officer", email: "jason@deepintel-demo.com" },
};

export function isPersonaId(id: unknown): id is PersonaId {
  return typeof id === "string" && (VALID_PERSONAS as readonly string[]).includes(id);
}

export function getEmailForPersona(id: PersonaId): string {
  return PERSONAS[id].email;
}

export function getPersonaForEmail(email: string): PersonaId | null {
  const lc = email.toLowerCase();
  for (const id of VALID_PERSONAS) {
    if (PERSONAS[id].email.toLowerCase() === lc) return id;
  }
  return null;
}
