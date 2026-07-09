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
  AccountPerson,
  ActivationSignalAssetKind,
  Brand,
  BrandVertical,
  PersonaId,
  Property,
  PropertyKind,
  PropertySportCategory,
  RelationshipKind,
  RelationshipStrength,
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
 * changes. Calls the admin_reject_review_row RPC (migration 0020)
 * which flips review_status to 'rejected' AND writes the audit_log
 * row in a single transaction (Codex BP-3 round-3 important #2 —
 * symmetric with admin_approve_review_row's audit-in-transaction
 * posture).
 *
 * Returns true if the row was pending and got flipped; false if the
 * row is no longer pending (caller surfaces 409 to the UI).
 */
export async function rejectReviewRow(
  reviewId: string,
  reviewerPersonaId: PersonaId,
  supa: ServiceClient = getServiceClient()
): Promise<boolean> {
  const { data, error } = await supa.rpc("admin_reject_review_row", {
    p_review_id: reviewId,
    p_reviewer_persona_id: reviewerPersonaId,
  });
  if (error) {
    const wrapped = new Error(`rejectReviewRow: ${error.message}`);
    (wrapped as Error & { code?: string }).code = error.code;
    throw wrapped;
  }
  return data === true;
}

// getReviewRow + writeReviewActionAudit were removed in round-4 — both
// approve and reject now use atomic RPCs (admin_approve_review_row,
// admin_reject_review_row) that write audit_log inside their own
// transactions. The store surface is now: list / get / mutate
// canonical entities, list review queue, approve/reject via RPC.

// ============================================================================
// BP-4 detail-view helpers
// ============================================================================

/** A sponsorship row joined with its property's canonical name. Used in
 *  Brand detail page to show "Active sponsorships" + their counterparty. */
export interface BrandSponsorshipRow {
  id: string;
  property_id: string;
  property_canonical_name: string;
  property_kind: PropertyKind;
  designation: string;
  designation_text: string | null;
  sponsorship_category: string | null;
  start_date: string | null;
  end_date: string | null;
  annual_value: number | null;
  currency: string | null;
  status: string;
  source_item_count: number;
}

/** Mirror — sponsorship joined with brand canonical_name for Property detail. */
export interface PropertySponsorshipRow {
  id: string;
  brand_id: string;
  brand_canonical_name: string;
  brand_vertical: BrandVertical | null;
  designation: string;
  designation_text: string | null;
  sponsorship_category: string | null;
  start_date: string | null;
  end_date: string | null;
  annual_value: number | null;
  currency: string | null;
  status: string;
  source_item_count: number;
}

/** A signal item that contributed to one of this entity's sponsorships.
 *  Used in the "Recent signals" panel. */
export interface EntitySignalRow {
  item_id: string;
  headline: string;
  ai_summary: string | null;
  source_name: string | null;
  source_category: string;
  severity: string;
  published_at: string | null;
  sponsorship_id: string;
}

export interface EntityActivationRow {
  id: string;
  brand_id: string;
  brand_canonical_name: string | null;
  property_id: string;
  property_canonical_name: string | null;
  sponsorship_id: string | null;
  is_ambush_candidate: boolean;
  asset_kind: ActivationSignalAssetKind;
  headline: string;
  summary: string;
  source_url: string;
  source_label: string;
  source_accessed_at: string;
  observed_at: string | null;
  confidence: number;
  sponsorship_designation: string | null;
  sponsorship_designation_text: string | null;
  sponsorship_status: string | null;
}

export interface EntityActivationSection {
  confirmed: EntityActivationRow[];
  pending_candidate_count: number;
}

export interface BrandDetail {
  brand: Brand;
  sponsorships: BrandSponsorshipRow[];
  recent_signals: EntitySignalRow[];
}

export interface PropertyDetail {
  property: Property;
  sponsorships: PropertySponsorshipRow[];
  recent_signals: EntitySignalRow[];
}

export interface EntityPersonSummary {
  id: string;
  full_name: string;
  title: string | null;
  seniority: string | null;
  primary_source_label: string | null;
  primary_source_url: string | null;
  primary_source_accessed_at: string | null;
}

export interface EntityRelationshipSummary {
  id: string;
  person_id: string;
  person_name: string;
  person_title: string | null;
  relationship_kind: RelationshipKind;
  target_label: string;
  relationship_strength: RelationshipStrength;
  source_label: string | null;
  source_url: string | null;
  source_accessed_at: string | null;
  source_quote: string | null;
}

export interface EntityPeopleSection {
  people: EntityPersonSummary[];
  relationships: EntityRelationshipSummary[];
  pending_candidate_count: number;
}

const RECENT_SIGNALS_CAP = 25;
const PEOPLE_SECTION_CAP = 12;
const ACTIVATION_SECTION_CAP = 12;

type RelationshipWithSubject = {
  id: string;
  relationship_kind: RelationshipKind;
  relationship_strength: RelationshipStrength;
  source_label: string | null;
  source_url: string | null;
  source_accessed_at: string | null;
  source_quote: string | null;
  subject_person: Pick<
    AccountPerson,
    "id" | "full_name" | "title" | "current_title" | "profile_status" | "is_deleted"
  > | Pick<
    AccountPerson,
    "id" | "full_name" | "title" | "current_title" | "profile_status" | "is_deleted"
  >[] | null;
};

function isRenderablePerson<T extends Pick<AccountPerson, "profile_status" | "is_deleted">>(
  person: T | null | undefined
): person is T {
  return !!person && person.profile_status === "canonical" && person.is_deleted !== true;
}

function personSummary(person: AccountPerson): EntityPersonSummary {
  return {
    id: person.id,
    full_name: person.full_name,
    title: person.current_title ?? person.title,
    seniority: person.seniority,
    primary_source_label: person.primary_source_label,
    primary_source_url: person.primary_source_url,
    primary_source_accessed_at: person.primary_source_accessed_at,
  };
}

function relationshipSummary(
  row: RelationshipWithSubject,
  targetLabel: string
): EntityRelationshipSummary | null {
  const person = pickEmbedded(row.subject_person);
  if (!isRenderablePerson(person)) return null;
  return {
    id: row.id,
    person_id: person.id,
    person_name: person.full_name,
    person_title: person.current_title ?? person.title,
    relationship_kind: row.relationship_kind,
    target_label: targetLabel,
    relationship_strength: row.relationship_strength,
    source_label: row.source_label,
    source_url: row.source_url,
    source_accessed_at: row.source_accessed_at,
    source_quote: row.source_quote,
  };
}

type RawActivationRow = {
  id: string;
  brand_id: string;
  property_id: string;
  sponsorship_id: string | null;
  is_ambush_candidate: boolean;
  asset_kind: ActivationSignalAssetKind;
  headline: string;
  summary: string;
  source_url: string;
  source_label: string;
  source_accessed_at: string;
  observed_at: string | null;
  confidence: number;
  brand: { canonical_name: string; is_deleted: boolean } | { canonical_name: string; is_deleted: boolean }[] | null;
  property: { canonical_name: string; is_deleted: boolean } | { canonical_name: string; is_deleted: boolean }[] | null;
  sponsorship: {
    designation: string;
    designation_text: string | null;
    status: string;
    is_deleted: boolean;
  } | {
    designation: string;
    designation_text: string | null;
    status: string;
    is_deleted: boolean;
  }[] | null;
};

function activationSummary(row: RawActivationRow): EntityActivationRow | null {
  const brand = pickEmbedded(row.brand);
  const property = pickEmbedded(row.property);
  const sponsorship = pickEmbedded(row.sponsorship);
  if (brand?.is_deleted || property?.is_deleted || sponsorship?.is_deleted) return null;
  return {
    id: row.id,
    brand_id: row.brand_id,
    brand_canonical_name: brand?.canonical_name ?? null,
    property_id: row.property_id,
    property_canonical_name: property?.canonical_name ?? null,
    sponsorship_id: row.sponsorship_id,
    is_ambush_candidate: row.is_ambush_candidate,
    asset_kind: row.asset_kind,
    headline: row.headline,
    summary: row.summary,
    source_url: row.source_url,
    source_label: row.source_label,
    source_accessed_at: row.source_accessed_at,
    observed_at: row.observed_at,
    confidence: row.confidence,
    sponsorship_designation: sponsorship?.designation ?? null,
    sponsorship_designation_text: sponsorship?.designation_text ?? null,
    sponsorship_status: sponsorship?.status ?? null,
  };
}

async function countPendingActivations(
  column: "brand_id" | "property_id",
  value: string,
  supa: ServiceClient
): Promise<number> {
  const { data, error } = await supa
    .from("activation_signals")
    .select("id")
    .eq(column, value)
    .eq("status", "review_pending")
    .eq("is_deleted", false)
    .limit(200);
  if (error) throw new Error(`countPendingActivations: ${error.message}`);
  return ((data as Array<{ id: string }> | null) ?? []).length;
}

async function listEntityActivations(
  column: "brand_id" | "property_id",
  value: string,
  includePendingCount: boolean,
  supa: ServiceClient
): Promise<EntityActivationSection> {
  const { data, error } = await supa
    .from("activation_signals")
    .select(
      `
      id, brand_id, property_id, sponsorship_id, is_ambush_candidate,
      asset_kind, headline, summary, source_url, source_label,
      source_accessed_at, observed_at, confidence,
      brand:brands!brand_id(canonical_name, is_deleted),
      property:properties!property_id(canonical_name, is_deleted),
      sponsorship:sponsorships!sponsorship_id(
        designation, designation_text, status, is_deleted
      )
    `
    )
    .eq(column, value)
    .eq("status", "confirmed")
    .eq("is_deleted", false)
    .order("observed_at", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(ACTIVATION_SECTION_CAP);
  if (error) throw new Error(`listEntityActivations: ${error.message}`);

  const confirmed = ((data as RawActivationRow[] | null) ?? [])
    .map(activationSummary)
    .filter((row): row is EntityActivationRow => row !== null);
  const pending_candidate_count = includePendingCount
    ? await countPendingActivations(column, value, supa)
    : 0;
  return { confirmed, pending_candidate_count };
}

export async function getBrandActivationSection(
  brandId: string,
  options: { includePendingCount?: boolean; supa?: ServiceClient } = {}
): Promise<EntityActivationSection> {
  const supa = options.supa ?? getServiceClient();
  return listEntityActivations(
    "brand_id",
    brandId,
    options.includePendingCount === true,
    supa
  );
}

export async function getPropertyActivationSection(
  propertyId: string,
  options: { includePendingCount?: boolean; supa?: ServiceClient } = {}
): Promise<EntityActivationSection> {
  const supa = options.supa ?? getServiceClient();
  return listEntityActivations(
    "property_id",
    propertyId,
    options.includePendingCount === true,
    supa
  );
}

/**
 * Hydrate a Brand detail view: the canonical row + non-deleted
 * sponsorships (with the linked Property's name) + recent signals
 * that contributed to any of those sponsorships.
 *
 * Returns null when the brand is missing or soft-deleted — the page
 * renders a 404.
 */
export async function getBrandDetail(
  brandId: string,
  supa: ServiceClient = getServiceClient()
): Promise<BrandDetail | null> {
  const brand = await getBrand(brandId, supa);
  if (!brand || brand.is_deleted) return null;

  // Sponsorships for this brand, with property name joined.
  const { data: spons, error: sponsErr } = await supa
    .from("sponsorships")
    .select(
      `id, property_id, designation, designation_text, sponsorship_category,
       start_date, end_date, annual_value, currency, status, source_item_ids,
       property:properties!property_id(canonical_name, property_kind, is_deleted)`
    )
    .eq("brand_id", brandId)
    .eq("is_deleted", false)
    .order("status", { ascending: true })
    .order("created_at", { ascending: false });
  if (sponsErr) throw new Error(`getBrandDetail sponsorships: ${sponsErr.message}`);

  type RawBrandSponsorship = {
    id: string;
    property_id: string;
    designation: string;
    designation_text: string | null;
    sponsorship_category: string | null;
    start_date: string | null;
    end_date: string | null;
    annual_value: number | null;
    currency: string | null;
    status: string;
    source_item_ids: string[] | null;
    property: {
      canonical_name: string;
      property_kind: PropertyKind;
      is_deleted: boolean;
    } | null;
  };
  // supabase-js infers embedded FK joins as arrays even when the FK
  // is many-to-one. We know each sponsorship has at most one property
  // (FK to single row); pickEmbedded handles either shape defensively
  // (Codex round-1 important #4).
  const rawSpons = (spons as unknown as RawBrandSponsorship[] | null) ?? [];

  // Pre-filter to sponsorships with a live counterparty BEFORE both
  // the sponsorships panel AND the recent signals derive from them.
  // Codex round-1 important #2: prior version filtered for the panel
  // but used the unfiltered list to gather source_item_ids — soft-
  // deleted counterparty's signals leaked into recent_signals.
  const liveSpons = rawSpons.filter((s) => {
    const prop = pickEmbedded(s.property);
    return prop !== null && !prop.is_deleted;
  });

  const sponsorships: BrandSponsorshipRow[] = liveSpons.map((s) => {
    const prop = pickEmbedded(s.property)!; // checked in liveSpons filter
    return {
      id: s.id,
      property_id: s.property_id,
      property_canonical_name: prop.canonical_name,
      property_kind: prop.property_kind,
      designation: s.designation,
      designation_text: s.designation_text,
      sponsorship_category: s.sponsorship_category,
      start_date: s.start_date,
      end_date: s.end_date,
      annual_value: s.annual_value,
      currency: s.currency,
      status: s.status,
      source_item_count: (s.source_item_ids ?? []).length,
    };
  });

  // Union of source_item_ids across LIVE sponsorships only.
  const itemIds = new Set<string>();
  for (const s of liveSpons) {
    for (const iid of s.source_item_ids ?? []) itemIds.add(iid);
  }
  const recent_signals = await hydrateRecentSignals(
    Array.from(itemIds),
    liveSpons.map((s) => ({ id: s.id, source_item_ids: s.source_item_ids ?? [] })),
    supa
  );

  return { brand, sponsorships, recent_signals };
}

async function countPendingForEntity(
  filters: Array<{ column: string; value: string | null }>,
  supa: ServiceClient
): Promise<number> {
  let total = 0;
  for (const filter of filters) {
    if (!filter.value) continue;
    const { data, error } = await supa
      .from("relationship_review_queue")
      .select("id")
      .eq("review_status", "pending")
      .eq(filter.column, filter.value)
      .limit(200);
    if (error) throw new Error(`countPendingForEntity: ${error.message}`);
    total += ((data as Array<{ id: string }> | null) ?? []).length;
  }
  return total;
}

async function listTargetRelationships(
  column: "object_account_id" | "object_brand_id" | "object_property_id",
  value: string | null,
  targetLabel: string,
  supa: ServiceClient,
  kinds?: RelationshipKind[]
): Promise<EntityRelationshipSummary[]> {
  if (!value) return [];
  let query = supa
    .from("relationships")
    .select(
      `
      id,
      relationship_kind,
      relationship_strength,
      source_label,
      source_url,
      source_accessed_at,
      source_quote,
      subject_person:account_people!subject_person_id(
        id, full_name, title, current_title, profile_status, is_deleted
      )
    `
    )
    .eq("status", "canonical")
    .eq("is_deleted", false)
    .eq(column, value)
    .order("source_accessed_at", { ascending: false })
    .limit(PEOPLE_SECTION_CAP);
  if (kinds && kinds.length > 0) {
    query = query.in("relationship_kind", kinds);
  }
  const { data, error } = await query;
  if (error) throw new Error(`listTargetRelationships: ${error.message}`);
  return ((data as RelationshipWithSubject[] | null) ?? [])
    .map((row) => relationshipSummary(row, targetLabel))
    .filter((row): row is EntityRelationshipSummary => row !== null);
}

export async function getBrandPeopleSection(
  brandId: string,
  options: { includePendingCount?: boolean; supa?: ServiceClient } = {}
): Promise<EntityPeopleSection> {
  const supa = options.supa ?? getServiceClient();
  const brand = await getBrand(brandId, supa);
  if (!brand || brand.is_deleted) {
    return { people: [], relationships: [], pending_candidate_count: 0 };
  }

  let people: EntityPersonSummary[] = [];
  if (brand.account_id) {
    const { data, error } = await supa
      .from("account_people")
      .select("*")
      .eq("account_id", brand.account_id)
      .eq("profile_status", "canonical")
      .eq("is_deleted", false)
      .order("seniority", { ascending: true })
      .order("full_name", { ascending: true })
      .limit(PEOPLE_SECTION_CAP);
    if (error) throw new Error(`getBrandPeopleSection people: ${error.message}`);
    people = ((data as AccountPerson[] | null) ?? []).map(personSummary);
  }

  const relationshipRows = [
    ...(await listTargetRelationships(
      "object_brand_id",
      brandId,
      brand.canonical_name,
      supa
    )),
    ...(await listTargetRelationships(
      "object_account_id",
      brand.account_id,
      brand.canonical_name,
      supa
    )),
  ];
  const relationships = Array.from(
    new Map(relationshipRows.map((row) => [row.id, row])).values()
  ).slice(0, PEOPLE_SECTION_CAP);

  const pending_candidate_count = options.includePendingCount
    ? await countPendingForEntity(
        [
          { column: "candidate_brand_id", value: brandId },
          { column: "candidate_object_brand_id", value: brandId },
          { column: "candidate_account_id", value: brand.account_id },
          { column: "candidate_object_account_id", value: brand.account_id },
        ],
        supa
      )
    : 0;

  return { people, relationships, pending_candidate_count };
}

/** Mirror of getBrandDetail for the Property side. */
export async function getPropertyDetail(
  propertyId: string,
  supa: ServiceClient = getServiceClient()
): Promise<PropertyDetail | null> {
  const property = await getProperty(propertyId, supa);
  if (!property || property.is_deleted) return null;

  const { data: spons, error: sponsErr } = await supa
    .from("sponsorships")
    .select(
      `id, brand_id, designation, designation_text, sponsorship_category,
       start_date, end_date, annual_value, currency, status, source_item_ids,
       brand:brands!brand_id(canonical_name, vertical, is_deleted)`
    )
    .eq("property_id", propertyId)
    .eq("is_deleted", false)
    .order("status", { ascending: true })
    .order("created_at", { ascending: false });
  if (sponsErr) throw new Error(`getPropertyDetail sponsorships: ${sponsErr.message}`);

  type RawPropertySponsorship = {
    id: string;
    brand_id: string;
    designation: string;
    designation_text: string | null;
    sponsorship_category: string | null;
    start_date: string | null;
    end_date: string | null;
    annual_value: number | null;
    currency: string | null;
    status: string;
    source_item_ids: string[] | null;
    brand: {
      canonical_name: string;
      vertical: BrandVertical | null;
      is_deleted: boolean;
    } | null;
  };
  const rawSpons = (spons as unknown as RawPropertySponsorship[] | null) ?? [];

  // Pre-filter to sponsorships with a live counterparty Brand before
  // panel + recent_signals derivation. Codex round-1 important #3
  // (mirror of important #2 on the brand side).
  const liveSpons = rawSpons.filter((s) => {
    const brand = pickEmbedded(s.brand);
    return brand !== null && !brand.is_deleted;
  });

  const sponsorships: PropertySponsorshipRow[] = liveSpons.map((s) => {
    const brand = pickEmbedded(s.brand)!;
    return {
      id: s.id,
      brand_id: s.brand_id,
      brand_canonical_name: brand.canonical_name,
      brand_vertical: brand.vertical,
      designation: s.designation,
      designation_text: s.designation_text,
      sponsorship_category: s.sponsorship_category,
      start_date: s.start_date,
      end_date: s.end_date,
      annual_value: s.annual_value,
      currency: s.currency,
      status: s.status,
      source_item_count: (s.source_item_ids ?? []).length,
    };
  });

  const itemIds = new Set<string>();
  for (const s of liveSpons) {
    for (const iid of s.source_item_ids ?? []) itemIds.add(iid);
  }
  const recent_signals = await hydrateRecentSignals(
    Array.from(itemIds),
    liveSpons.map((s) => ({ id: s.id, source_item_ids: s.source_item_ids ?? [] })),
    supa
  );

  return { property, sponsorships, recent_signals };
}

export async function getPropertyPeopleSection(
  propertyId: string,
  options: { includePendingCount?: boolean; supa?: ServiceClient } = {}
): Promise<EntityPeopleSection> {
  const supa = options.supa ?? getServiceClient();
  const property = await getProperty(propertyId, supa);
  if (!property || property.is_deleted) {
    return { people: [], relationships: [], pending_candidate_count: 0 };
  }

  const relationships = await listTargetRelationships(
    "object_property_id",
    propertyId,
    property.canonical_name,
    supa,
    ["board_member", "advisor"]
  );
  const pending_candidate_count = options.includePendingCount
    ? await countPendingForEntity(
        [{ column: "candidate_object_property_id", value: propertyId }],
        supa
      )
    : 0;

  return { people: [], relationships, pending_candidate_count };
}

/**
 * Defensive accessor for PostgREST embedded FK resources. supabase-js
 * sometimes returns the embed as a single object and sometimes as an
 * array-of-one depending on version + relationship inference. Callers
 * use this to read either shape safely. Codex round-1 important #4.
 */
function pickEmbedded<T>(value: T | T[] | null | undefined): T | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return (value[0] as T | undefined) ?? null;
  return value;
}

export const brandPropertyStoreTestHooks = {
  isRenderablePerson,
};

/**
 * Hydrate item rows for the recent-signals panel and stamp the
 * sponsorship_id each item came from. Capped at RECENT_SIGNALS_CAP.
 *
 * Codex round-1 important #5: chunks the `.in("id", ...)` query to
 * avoid the PostgREST URL-length cap (~8KB) when a brand or property
 * has many source items. Same DEDUP_BATCH posture used elsewhere in
 * the codebase. UUIDs are 36 chars + URL encoding (~50 chars each);
 * a chunk of 50 keeps the URL well under the cap.
 */
async function hydrateRecentSignals(
  itemIds: string[],
  sponsorships: Array<{ id: string; source_item_ids: string[] }>,
  supa: ServiceClient
): Promise<EntitySignalRow[]> {
  if (itemIds.length === 0) return [];

  // Reverse map: item_id -> sponsorship_id (first match wins; an item
  // should belong to one sponsorship under BP-3 cross-attribution
  // guard, but legacy data could violate).
  const itemToSponsorship = new Map<string, string>();
  for (const s of sponsorships) {
    for (const iid of s.source_item_ids) {
      if (!itemToSponsorship.has(iid)) itemToSponsorship.set(iid, s.id);
    }
  }

  type ItemRow = {
    id: string;
    headline: string;
    ai_summary: string | null;
    source_name: string | null;
    source_category: string;
    severity: string;
    published_at: string | null;
  };

  // Chunk the IN to stay under the PostgREST URL cap.
  const ITEM_FETCH_CHUNK = 50;
  const all: ItemRow[] = [];
  for (let i = 0; i < itemIds.length; i += ITEM_FETCH_CHUNK) {
    const chunk = itemIds.slice(i, i + ITEM_FETCH_CHUNK);
    const { data, error } = await supa
      .from("items")
      .select("id, headline, ai_summary, source_name, source_category, severity, published_at")
      .in("id", chunk);
    if (error) throw new Error(`hydrateRecentSignals chunk ${i}: ${error.message}`);
    for (const row of (data as ItemRow[] | null) ?? []) all.push(row);
  }

  // Sort all results across chunks by published_at desc, then cap.
  all.sort((a, b) => {
    const ta = a.published_at ? new Date(a.published_at).getTime() : 0;
    const tb = b.published_at ? new Date(b.published_at).getTime() : 0;
    return tb - ta;
  });
  const capped = all.slice(0, RECENT_SIGNALS_CAP);

  return capped.map((r) => ({
    item_id: r.id,
    headline: r.headline,
    ai_summary: r.ai_summary,
    source_name: r.source_name,
    source_category: r.source_category,
    severity: r.severity,
    published_at: r.published_at,
    sponsorship_id: itemToSponsorship.get(r.id) ?? "",
  }));
}

// ============================================================================
// Bulk entity-badges helper for the Team Feed
// ============================================================================

export interface EntityBadge {
  type: "brand" | "property";
  entity_id: string;
  canonical_name: string;
  sponsorship_id: string;
  designation: string;
}

/**
 * For a batch of item IDs, return the entity badges to render under
 * each item card on the Team Feed. Each item can have zero or more
 * badges; in practice (under BP-3 cross-attribution guard) at most
 * one sponsorship per item → two badges (brand + property).
 *
 * Soft-deleted brands / properties / sponsorships are filtered out;
 * a deleted entity should not appear as a clickable badge.
 */
export async function getEntityBadgesBulk(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<Map<string, EntityBadge[]>> {
  const map = new Map<string, EntityBadge[]>();
  if (itemIds.length === 0) return map;

  // Find every (non-deleted) sponsorship whose source_item_ids contains
  // any of these item IDs. Uses the GIN index on source_item_ids via
  // the && (overlap) operator.
  const { data, error } = await supa
    .from("sponsorships")
    .select(
      `id, brand_id, property_id, designation, source_item_ids,
       brand:brands!brand_id(canonical_name, is_deleted),
       property:properties!property_id(canonical_name, is_deleted)`
    )
    .overlaps("source_item_ids", itemIds)
    .eq("is_deleted", false);
  if (error) throw new Error(`getEntityBadgesBulk: ${error.message}`);

  type RawSponsorship = {
    id: string;
    brand_id: string;
    property_id: string;
    designation: string;
    source_item_ids: string[] | null;
    brand: { canonical_name: string; is_deleted: boolean } | null;
    property: { canonical_name: string; is_deleted: boolean } | null;
  };
  const rows = (data as unknown as RawSponsorship[] | null) ?? [];
  const itemIdSet = new Set(itemIds);

  for (const s of rows) {
    const brand = pickEmbedded(s.brand);
    const property = pickEmbedded(s.property);
    if (!brand || brand.is_deleted) continue;
    if (!property || property.is_deleted) continue;
    const badges: EntityBadge[] = [
      {
        type: "brand",
        entity_id: s.brand_id,
        canonical_name: brand.canonical_name,
        sponsorship_id: s.id,
        designation: s.designation,
      },
      {
        type: "property",
        entity_id: s.property_id,
        canonical_name: property.canonical_name,
        sponsorship_id: s.id,
        designation: s.designation,
      },
    ];
    for (const iid of s.source_item_ids ?? []) {
      if (!itemIdSet.has(iid)) continue;
      const existing = map.get(iid) ?? [];
      // Dedupe by type + entity_id + designation so multi-designation
      // sponsorships under the same Brand × Property pair show as
      // distinct badges. Codex round-1 important #7: prior dedupe was
      // type + entity_id only and collapsed materially different
      // relationships.
      for (const b of badges) {
        if (
          !existing.some(
            (e) =>
              e.type === b.type &&
              e.entity_id === b.entity_id &&
              e.designation === b.designation
          )
        ) {
          existing.push(b);
        }
      }
      map.set(iid, existing);
    }
  }

  return map;
}

export async function getActivationBadgesBulk(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<Set<string>> {
  const set = new Set<string>();
  if (itemIds.length === 0) return set;

  const { data, error } = await supa
    .from("activation_signals")
    .select("source_item_id")
    .in("source_item_id", itemIds)
    .in("status", ["review_pending", "confirmed"])
    .eq("is_deleted", false);
  if (error) throw new Error(`getActivationBadgesBulk: ${error.message}`);

  for (const row of (data as Array<{ source_item_id: string | null }> | null) ?? []) {
    if (row.source_item_id) set.add(row.source_item_id);
  }
  return set;
}
