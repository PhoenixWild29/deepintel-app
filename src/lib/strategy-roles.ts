// Strategy Dev Agent role helpers — SD-1.
//
// Per Spec_Order_3 §2.1 the admin input surface is admin-only, and
// per §2.3 the "set as canonical" approval action is reviewer-only.
// v0.1 ships these as a config-based mapping rather than a DB-backed
// roles table — see open question #3 in the SD-1 plan-only review
// (Codex approved config-based for v0.1 with the note that DB-backed
// roles can come later if SportsBiz adds more personas or wants
// finer-grained role differentiation).
//
// The role gates are enforced server-side on every endpoint that
// mutates strategy state (SD-2 admin write routes, SD-3 approval
// route). Client-side gating is best-effort UX only.

import type { PersonaId } from "@/types";

// Admin: can edit the seven structured capability inputs and submit
// drafts for review. v0.1 only Steve.
const STRATEGY_ADMIN_PERSONAS: ReadonlySet<PersonaId> = new Set(["steve"]);

// Reviewer: can approve a submitted draft, archive a previously
// approved version, and otherwise change which version is canonical.
// v0.1: Steve + Dave. Dave is the natural second reviewer because
// he's already the principal driver of the Deal Ops surface that
// fed into the Plan.
const STRATEGY_REVIEWER_PERSONAS: ReadonlySet<PersonaId> = new Set([
  "steve",
  "dave",
]);

export function isStrategyAdmin(persona: PersonaId): boolean {
  return STRATEGY_ADMIN_PERSONAS.has(persona);
}

export function isStrategyReviewer(persona: PersonaId): boolean {
  return STRATEGY_REVIEWER_PERSONAS.has(persona);
}
