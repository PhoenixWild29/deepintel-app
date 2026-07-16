// Persona display + email mapping for the DeepIntel demo accounts.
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

export const PERSONA_IDS: readonly PersonaId[] = [
  "steve",
  "dave",
  "sarah",
  "jason",
  "ryan",
  "michael",
];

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
  ryan: { name: "Ryan Kooser", role: "Sales Lead", email: "ryan@deepintel-demo.com" },
  michael: { name: "Michael Robichaud", role: "Sales, Golf and Premium Events", email: "michael@deepintel-demo.com" },
};

export function isPersonaId(id: unknown): id is PersonaId {
  return typeof id === "string" && (PERSONA_IDS as readonly string[]).includes(id);
}

export function getEmailForPersona(id: PersonaId): string {
  return PERSONAS[id].email;
}

export function getPersonaForEmail(email: string): PersonaId | null {
  const lc = email.toLowerCase();
  for (const id of PERSONA_IDS) {
    if (PERSONAS[id].email.toLowerCase() === lc) return id;
  }
  return null;
}
