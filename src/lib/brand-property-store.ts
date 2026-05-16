// Brand / Property / Resolver-review-queue store helpers — Order 5 BP-3.
//
// Server-side data access for the admin curation surface. All callers
// are server routes; the service-role client is used directly. The
// /api/entity-admin/* routes re-enforce the admin role gate on top
// of these helpers.
//
// Spec_Order_5 §3 content rules baked in here:
//   - Brand / Property creation is admin-curated only (these helpers
//     are the only path; the resolver agent never creates canonical
//     Brand or Property rows).
//   - Soft-delete only — `is_deleted = true`, never row DELETE.
//   - Append-only triggers / unique partial indexes enforced at the
//     DB layer (migration 0018 + 0019); these helpers surface DB
//     errors verbatim so callers can return useful 400s.

import { getServiceClient } from "./supabase";
import type {
  Brand,
  BrandVertical,
  PersonaId,
  Property,
  PropertyKind,
  PropertySportCategory,
  ResolverReviewQueueEntry,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

const LIST_DEFAULT_LIMIT = 50;
const LIST_MAX_LIMIT = 200;

// ============================================================================
// Brand helpers
// ============================================================================

export async function listBrands(
  limit: number = LIST_DEFAULT_LIMIT,
  supa: ServiceClient = getServiceClient()
): Promise<Brand[]> {
  const cap = Math.max(1, Math.min(limit, LIST_MAX_LIMIT));
  const { data, error } = await supa
    .from("brands")
    .select("*")
    .eq("is_deleted", false)
    .order("canonical_name", { ascending: true })
    .limit(cap);
  if (error) throw new Error(`listBrands: ${error.message}`);
  return (data as Brand[] | null) ?? [];
}

export async function getBrand(
  id: string,
  supa: ServiceClient = getServiceClient()
): Promise<Brand | null> {
  const { data, error } = await supa
    .from("brands")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`getBrand: ${error.message}`);
  return (data as Brand | null) ?? null;
}

export interface CreateBrandInput {
  canonical_name: string;
  aliases?: string[];
  parent_brand_id?: string | null;
  vertical?: BrandVertical | null;
  country?: string | null;
  region?: string | null;
  aor_name?: string | null;
  aor_contact?: string | null;
  public_website?: string | null;
  notes?: string | null;
  account_id?: string | null;
  created_by_persona_id: PersonaId;
}

export async function createBrand(
  input: CreateBrandInput,
  supa: ServiceClient = getServiceClient()
): Promise<Brand> {
  const name = input.canonical_name.trim();
  if (name.length === 0) {
    throw new Error("createBrand: canonical_name required");
  }
  const { data, error } = await supa
    .from("brands")
    .insert({
      canonical_name: name,
      aliases: input.aliases ?? [],
      parent_brand_id: input.parent_brand_id ?? null,
      vertical: input.vertical ?? null,
      country: input.country ?? null,
      region: input.region ?? null,
      aor_name: input.aor_name ?? null,
      aor_contact: input.aor_contact ?? null,
      aor_last_updated: input.aor_name ? new Date().toISOString() : null,
      public_website: input.public_website ?? null,
      notes: input.notes ?? null,
      account_id: input.account_id ?? null,
      created_by_persona_id: input.created_by_persona_id,
    })
    .select("*")
    .single();
  if (error) throw new Error(`createBrand: ${error.message}`);
  return data as Brand;
}

export interface UpdateBrandInput {
  canonical_name?: string;
  aliases?: string[];
  parent_brand_id?: string | null;
  vertical?: BrandVertical | null;
  country?: string | null;
  region?: string | null;
  aor_name?: string | null;
  aor_contact?: string | null;
  public_website?: string | null;
  notes?: string | null;
  account_id?: string | null;
}

export async function updateBrand(
  id: string,
  input: UpdateBrandInput,
  supa: ServiceClient = getServiceClient()
): Promise<Brand> {
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(input) as (keyof UpdateBrandInput)[]) {
    if (input[k] !== undefined) patch[k] = input[k];
  }
  if (Object.keys(patch).length === 0) {
    throw new Error("updateBrand: no fields to update");
  }
  // Bump aor_last_updated when the AOR name changes.
  if ("aor_name" in patch) {
    patch.aor_last_updated = patch.aor_name ? new Date().toISOString() : null;
  }
  const { data, error } = await supa
    .from("brands")
    .update(patch)
    .eq("id", id)
    .eq("is_deleted", false)
    .select("*")
    .single();
  if (error) throw new Error(`updateBrand: ${error.message}`);
  return data as Brand;
}

export async function softDeleteBrand(
  id: string,
  supa: ServiceClient = getServiceClient()
): Promise<void> {
  const { error } = await supa
    .from("brands")
    .update({ is_deleted: true })
    .eq("id", id);
  if (error) throw new Error(`softDeleteBrand: ${error.message}`);
}

// ============================================================================
// Property helpers (same shape as Brand)
// ============================================================================

export async function listProperties(
  limit: number = LIST_DEFAULT_LIMIT,
  supa: ServiceClient = getServiceClient()
): Promise<Property[]> {
  const cap = Math.max(1, Math.min(limit, LIST_MAX_LIMIT));
  const { data, error } = await supa
    .from("properties")
    .select("*")
    .eq("is_deleted", false)
    .order("canonical_name", { ascending: true })
    .limit(cap);
  if (error) throw new Error(`listProperties: ${error.message}`);
  return (data as Property[] | null) ?? [];
}

export async function getProperty(
  id: string,
  supa: ServiceClient = getServiceClient()
): Promise<Property | null> {
  const { data, error } = await supa
    .from("properties")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`getProperty: ${error.message}`);
  return (data as Property | null) ?? null;
}

export interface CreatePropertyInput {
  canonical_name: string;
  aliases?: string[];
  parent_property_id?: string | null;
  property_kind: PropertyKind;
  sport_category?: PropertySportCategory | null;
  geography?: string | null;
  public_website?: string | null;
  notes?: string | null;
  created_by_persona_id: PersonaId;
}

export async function createProperty(
  input: CreatePropertyInput,
  supa: ServiceClient = getServiceClient()
): Promise<Property> {
  const name = input.canonical_name.trim();
  if (name.length === 0) {
    throw new Error("createProperty: canonical_name required");
  }
  const { data, error } = await supa
    .from("properties")
    .insert({
      canonical_name: name,
      aliases: input.aliases ?? [],
      parent_property_id: input.parent_property_id ?? null,
      property_kind: input.property_kind,
      sport_category: input.sport_category ?? null,
      geography: input.geography ?? null,
      public_website: input.public_website ?? null,
      notes: input.notes ?? null,
      created_by_persona_id: input.created_by_persona_id,
    })
    .select("*")
    .single();
  if (error) throw new Error(`createProperty: ${error.message}`);
  return data as Property;
}

export interface UpdatePropertyInput {
  canonical_name?: string;
  aliases?: string[];
  parent_property_id?: string | null;
  property_kind?: PropertyKind;
  sport_category?: PropertySportCategory | null;
  geography?: string | null;
  public_website?: string | null;
  notes?: string | null;
}

export async function updateProperty(
  id: string,
  input: UpdatePropertyInput,
  supa: ServiceClient = getServiceClient()
): Promise<Property> {
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(input) as (keyof UpdatePropertyInput)[]) {
    if (input[k] !== undefined) patch[k] = input[k];
  }
  if (Object.keys(patch).length === 0) {
    throw new Error("updateProperty: no fields to update");
  }
  const { data, error } = await supa
    .from("properties")
    .update(patch)
    .eq("id", id)
    .eq("is_deleted", false)
    .select("*")
    .single();
  if (error) throw new Error(`updateProperty: ${error.message}`);
  return data as Property;
}

export async function softDeleteProperty(
  id: string,
  supa: ServiceClient = getServiceClient()
): Promise<void> {
  const { error } = await supa
    .from("properties")
    .update({ is_deleted: true })
    .eq("id", id);
  if (error) throw new Error(`softDeleteProperty: ${error.message}`);
}

// ============================================================================
// Resolver review queue helpers
// ============================================================================

/**
 * Hydrated review queue entry — joins item + candidate canonical rows
 * so the admin UI doesn't need extra fetches per row.
 */
export interface HydratedReviewQueueEntry extends ResolverReviewQueueEntry {
  item_headline: string | null;
  item_ai_summary: string | null;
  item_source_name: string | null;
  item_source_category: string | null;
  item_published_at: string | null;
  candidate_brand_canonical_name: string | null;
  candidate_property_canonical_name: string | null;
  candidate_sponsorship_status: string | null;
  candidate_sponsorship_designation: string | null;
}

export async function listReviewQueue(
  status: "pending" | "all" = "pending",
  limit: number = LIST_DEFAULT_LIMIT,
  supa: ServiceClient = getServiceClient()
): Promise<HydratedReviewQueueEntry[]> {
  const cap = Math.max(1, Math.min(limit, LIST_MAX_LIMIT));
  // PostgREST embedded resource syntax uses the FK COLUMN name (not the
  // constraint name) to disambiguate which FK to follow. Column-based
  // hints are more robust against migration iterations that might rename
  // the underlying constraint. Codex round-1 BP-3 important #4.
  let query = supa
    .from("resolver_review_queue")
    .select(
      `
      *,
      item:items!source_item_id(
        headline, ai_summary, source_name, source_category, published_at
      ),
      brand:brands!candidate_brand_id(canonical_name),
      property:properties!candidate_property_id(canonical_name),
      sponsorship:sponsorships!candidate_sponsorship_id(
        status, designation
      )
    `
    )
    .order("created_at", { ascending: false })
    .limit(cap);
  if (status === "pending") {
    query = query.eq("review_status", "pending");
  }
  const { data, error } = await query;
  if (error) throw new Error(`listReviewQueue: ${error.message}`);

  type RawRow = ResolverReviewQueueEntry & {
    item: {
      headline: string | null;
      ai_summary: string | null;
      source_name: string | null;
      source_category: string | null;
      published_at: string | null;
    } | null;
    brand: { canonical_name: string } | null;
    property: { canonical_name: string } | null;
    sponsorship: { status: string; designation: string } | null;
  };

  const rows = (data as RawRow[] | null) ?? [];
  return rows.map(
    (r): HydratedReviewQueueEntry => ({
      id: r.id,
      source_item_id: r.source_item_id,
      candidate_brand_id: r.candidate_brand_id,
      candidate_property_id: r.candidate_property_id,
      candidate_sponsorship_id: r.candidate_sponsorship_id,
      candidate_new_brand_name: r.candidate_new_brand_name,
      candidate_new_property_name: r.candidate_new_property_name,
      brand_match_confidence: r.brand_match_confidence,
      property_match_confidence: r.property_match_confidence,
      resolver_used_llm: r.resolver_used_llm,
      llm_rationale_brand: r.llm_rationale_brand,
      llm_rationale_property: r.llm_rationale_property,
      is_sponsorship_event: r.is_sponsorship_event,
      review_status: r.review_status,
      reviewed_by_persona_id: r.reviewed_by_persona_id,
      reviewed_at: r.reviewed_at,
      resolver_correlation_id: r.resolver_correlation_id,
      created_at: r.created_at,
      item_headline: r.item?.headline ?? null,
      item_ai_summary: r.item?.ai_summary ?? null,
      item_source_name: r.item?.source_name ?? null,
      item_source_category: r.item?.source_category ?? null,
      item_published_at: r.item?.published_at ?? null,
      candidate_brand_canonical_name: r.brand?.canonical_name ?? null,
      candidate_property_canonical_name: r.property?.canonical_name ?? null,
      candidate_sponsorship_status: r.sponsorship?.status ?? null,
      candidate_sponsorship_designation: r.sponsorship?.designation ?? null,
    })
  );
}

/**
 * Approve a pending review queue row WITH canonical curation. Calls
 * the admin_approve_review_row RPC (migration 0020) which atomically:
 *   1. Locks the review row WHERE review_status='pending' (so a
 *      concurrent approve race-loses cleanly).
 *   2. Computes final brand/property by COALESCEing override against
 *      the locked row's candidate fields. Both must end non-null.
 *   3. Finds-or-creates a Sponsorship for the final pair.
 *   4. Refuses if the source item is already attributed to a
 *      different sponsorship (cross-attribution guard).
 *   5. Updates the review row + writes audit_log — all inside the
 *      same transaction, so an audit failure rolls back the
 *      canonical change.
 *
 * overrideBrandId / overridePropertyId are nullable. Null means
 * "fall back to the row's candidate field". The RPC handles the
 * fallback under lock so the audit's overrode_* flags stay accurate
 * even under racing admin edits. Codex BP-3 round-2 important #1.
 *
 * Returns the sponsorship_id the row now references. The RPC also
 * writes the audit_log row internally; no separate audit call is
 * needed here.
 *
 * Errors propagate as supabase-js error objects with .code (Postgres
 * SQLSTATE) and .message. The API route maps them to HTTP statuses:
 *   - "not pending or does not exist"           -> 409
 *   - "no source_item_id (orphaned)"            -> 404
 *   - "already attributed to sponsorship"       -> 409
 *   - error.code === '23503' (FK violation)     -> 400
 *   - else                                       -> 500
 */
export async function approveReviewRow(
  reviewId: string,
  overrideBrandId: string | null,
  overridePropertyId: string | null,
  reviewerPersonaId: PersonaId,
  supa: ServiceClient = getServiceClient()
): Promise<{ sponsorshipId: string }> {
  const { data, error } = await supa.rpc("admin_approve_review_row", {
    p_review_id: reviewId,
    p_override_brand_id: overrideBrandId,
    p_override_property_id: overridePropertyId,
    p_reviewer_persona_id: reviewerPersonaId,
  });
  if (error) {
    // Preserve the Postgres error code on the thrown error so the
    // route can map by code (.code === '23503' etc.) instead of
    // brittle message regex. Codex BP-3 round-2 important #4.
    const wrapped = new Error(`approveReviewRow: ${error.message}`);
    (wrapped as Error & { code?: string }).code = error.code;
    throw wrapped;
  }
  if (typeof data !== "string" || data.length === 0) {
    throw new Error("approveReviewRow: RPC returned no sponsorship_id");
  }
  return { sponsorshipId: data };
}

/**
 * Reject a pending review queue row. Audit-only — no canonical state
 * changes. The row's resolver-decision fields are preserved so the
 * rejection rationale is forensically queryable.
 *
 * Returns null when the row is no longer pending (caller surfaces
 * 409 to the UI for double-click guards / stale UI). Caller writes
 * the audit_log row.
 */
export async function rejectReviewRow(
  reviewId: string,
  reviewerPersonaId: PersonaId,
  supa: ServiceClient = getServiceClient()
): Promise<ResolverReviewQueueEntry | null> {
  const { data, error } = await supa
    .from("resolver_review_queue")
    .update({
      review_status: "rejected",
      reviewed_by_persona_id: reviewerPersonaId,
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", reviewId)
    .eq("review_status", "pending")
    .select("*")
    .maybeSingle();
  if (error) throw new Error(`rejectReviewRow: ${error.message}`);
  return (data as ResolverReviewQueueEntry | null) ?? null;
}

/**
 * Fetch a single review queue row by id (for the approval API route
 * to know the resolver's original candidates before applying admin
 * overrides).
 */
export async function getReviewRow(
  reviewId: string,
  supa: ServiceClient = getServiceClient()
): Promise<ResolverReviewQueueEntry | null> {
  const { data, error } = await supa
    .from("resolver_review_queue")
    .select("*")
    .eq("id", reviewId)
    .maybeSingle();
  if (error) throw new Error(`getReviewRow: ${error.message}`);
  return (data as ResolverReviewQueueEntry | null) ?? null;
}

/**
 * Write an admin curation action to audit_log. Same pattern as
 * Strategy Admin SD-3 approval audits and Knowledge Admin acknowledge
 * audits. Codex BP-3 round-1 important #2: the prior setReviewStatus
 * helper wrote no audit_log row; admin curation actions are now
 * captured alongside the lifecycle CHECK reviewer + timestamp.
 *
 * Fail-soft: a failed audit insert logs a warning but doesn't break
 * the calling endpoint. The canonical state change is the load-
 * bearing transition; the audit row is forensic.
 */
export async function writeReviewActionAudit(
  reviewId: string,
  action: "approve" | "reject",
  reviewerPersonaId: PersonaId,
  details: {
    sponsorship_id?: string | null;
    final_brand_id?: string | null;
    final_property_id?: string | null;
    overrode_brand?: boolean;
    overrode_property?: boolean;
    source_item_id?: string | null;
  },
  supa: ServiceClient = getServiceClient()
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "entity_admin",
      tool: "review_queue_action",
      args: {
        review_id: reviewId,
        action,
        reviewer_persona_id: reviewerPersonaId,
        ...details,
      },
      security_flags: [],
    });
    if (error) {
      console.warn("[entity_admin] audit_log insert error:", error.message);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity_admin] audit_log insert threw:", msg);
  }
}
