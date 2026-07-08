import { getServiceClient } from "./supabase";
import type {
  RelationshipConfidenceBand,
  RelationshipKind,
  RelationshipReviewStatus,
  RelationshipStrength,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

export interface WarmPathPerson {
  id: string | null;
  name: string;
  title: string | null;
}

export interface WarmPathElement {
  status: "reviewed" | "pending";
  relationship_id: string | null;
  person: WarmPathPerson;
  relationship_kind: RelationshipKind | null;
  target_label: string;
  source_label: string | null;
  source_url: string | null;
  source_accessed_at: string | null;
  relationship_strength: RelationshipStrength | null;
  confidence_band?: RelationshipConfidenceBand | null;
  evidence?: string | null;
}

export interface WarmPath {
  id: string;
  status: "reviewed" | "pending";
  elements: WarmPathElement[];
  rank_strength: RelationshipStrength | null;
  rank_accessed_at: string | null;
  rank_confidence: number | null;
}

export interface WarmPathSummary {
  account_id: string;
  brand_ids: string[];
  paths: WarmPath[];
  pending_candidate_count: number;
}

interface BrandRow {
  id: string;
  canonical_name: string;
}

interface PersonJoin {
  id: string;
  full_name: string;
  title: string | null;
  current_title: string | null;
  profile_status: string | null;
  is_deleted: boolean | null;
}

interface LabelJoin {
  id: string;
  canonical_name: string;
}

interface RelationshipRow {
  id: string;
  relationship_kind: RelationshipKind;
  subject_person_id: string;
  object_person_id: string | null;
  object_account_id: string | null;
  object_brand_id: string | null;
  relationship_strength: RelationshipStrength;
  source_label: string | null;
  source_url: string | null;
  source_accessed_at: string | null;
  source_quote: string | null;
  confidence: number | null;
  subject_person: PersonJoin | PersonJoin[] | null;
  object_person: PersonJoin | PersonJoin[] | null;
  object_account: LabelJoin | LabelJoin[] | null;
  object_brand: LabelJoin | LabelJoin[] | null;
}

interface PendingQueueRow {
  id: string;
  candidate_full_name: string | null;
  candidate_title: string | null;
  candidate_relationship_kind: RelationshipKind | null;
  candidate_evidence_snippet: string | null;
  candidate_relationship_confidence: number | null;
  candidate_person_confidence: number | null;
  candidate_object_account_id: string | null;
  candidate_object_brand_id: string | null;
  source_label: string | null;
  source_url: string | null;
  source_accessed_at: string | null;
  confidence_band: RelationshipConfidenceBand | null;
  review_status: RelationshipReviewStatus;
  candidate_person: PersonJoin | PersonJoin[] | null;
  subject_person: PersonJoin | PersonJoin[] | null;
  object_account: LabelJoin | LabelJoin[] | null;
  object_brand: LabelJoin | LabelJoin[] | null;
}

const DEFAULT_LIMIT = 8;

const REL_SELECT = `
  id,
  relationship_kind,
  subject_person_id,
  object_person_id,
  object_account_id,
  object_brand_id,
  relationship_strength,
  source_label,
  source_url,
  source_accessed_at,
  source_quote,
  confidence,
  subject_person:account_people!subject_person_id(id, full_name, title, current_title, profile_status, is_deleted),
  object_person:account_people!object_person_id(id, full_name, title, current_title, profile_status, is_deleted),
  object_account:accounts!object_account_id(id, canonical_name),
  object_brand:brands!object_brand_id(id, canonical_name)
`;

const PENDING_SELECT = `
  id,
  candidate_full_name,
  candidate_title,
  candidate_relationship_kind,
  candidate_evidence_snippet,
  candidate_relationship_confidence,
  candidate_person_confidence,
  candidate_object_account_id,
  candidate_object_brand_id,
  source_label,
  source_url,
  source_accessed_at,
  confidence_band,
  review_status,
  candidate_person:account_people!candidate_person_id(id, full_name, title, current_title, profile_status, is_deleted),
  subject_person:account_people!candidate_subject_person_id(id, full_name, title, current_title, profile_status, is_deleted),
  object_account:accounts!candidate_object_account_id(id, canonical_name),
  object_brand:brands!candidate_object_brand_id(id, canonical_name)
`;

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function isCanonicalPerson(person: PersonJoin | null): person is PersonJoin {
  return !!person && person.profile_status === "canonical" && person.is_deleted !== true;
}

function personLabel(person: PersonJoin | null, fallbackName?: string | null, fallbackTitle?: string | null): WarmPathPerson | null {
  if (person && person.is_deleted !== true) {
    return {
      id: person.id,
      name: person.full_name,
      title: person.current_title ?? person.title,
    };
  }
  const name = fallbackName?.trim();
  if (!name) return null;
  return { id: null, name, title: fallbackTitle ?? null };
}

function strengthScore(value: RelationshipStrength | null): number {
  if (value === "explicit") return 3;
  if (value === "strong_public") return 2;
  if (value === "weak_public") return 1;
  return 0;
}

function pathStrength(elements: WarmPathElement[]): RelationshipStrength | null {
  let weakest: RelationshipStrength | null = null;
  for (const element of elements) {
    const strength = element.relationship_strength;
    if (!strength) continue;
    if (!weakest || strengthScore(strength) < strengthScore(weakest)) {
      weakest = strength;
    }
  }
  return weakest;
}

function mostRecent(elements: WarmPathElement[]): string | null {
  return elements
    .map((element) => element.source_accessed_at)
    .filter((value): value is string => !!value)
    .sort()
    .at(-1) ?? null;
}

function confidenceForPath(row: RelationshipRow, hop?: RelationshipRow): number | null {
  const values = [row.confidence, hop?.confidence].filter(
    (value): value is number => typeof value === "number"
  );
  if (values.length === 0) return null;
  return Math.min(...values);
}

function targetLabel(row: RelationshipRow): string {
  return (
    one(row.object_brand)?.canonical_name ??
    one(row.object_account)?.canonical_name ??
    one(row.object_person)?.full_name ??
    "target"
  );
}

function relationshipElement(row: RelationshipRow): WarmPathElement | null {
  const person = one(row.subject_person);
  if (!isCanonicalPerson(person)) return null;
  return {
    status: "reviewed",
    relationship_id: row.id,
    person: personLabel(person)!,
    relationship_kind: row.relationship_kind,
    target_label: targetLabel(row),
    source_label: row.source_label,
    source_url: row.source_url,
    source_accessed_at: row.source_accessed_at,
    relationship_strength: row.relationship_strength,
    evidence: row.source_quote,
  };
}

function personHopElement(row: RelationshipRow): WarmPathElement | null {
  const subject = one(row.subject_person);
  const objectPerson = one(row.object_person);
  if (!isCanonicalPerson(subject) || !isCanonicalPerson(objectPerson)) return null;
  return {
    status: "reviewed",
    relationship_id: row.id,
    person: personLabel(subject)!,
    relationship_kind: row.relationship_kind,
    target_label: objectPerson.full_name,
    source_label: row.source_label,
    source_url: row.source_url,
    source_accessed_at: row.source_accessed_at,
    relationship_strength: row.relationship_strength,
    evidence: row.source_quote,
  };
}

function buildReviewedPath(companyEdge: RelationshipRow, personHop?: RelationshipRow): WarmPath | null {
  const companyElement = relationshipElement(companyEdge);
  if (!companyElement) return null;
  const elements = personHop ? [personHopElement(personHop), companyElement].filter(Boolean) as WarmPathElement[] : [companyElement];
  if (elements.length === 0) return null;
  const rankStrength = pathStrength(elements);
  return {
    id: personHop ? `${personHop.id}:${companyEdge.id}` : companyEdge.id,
    status: "reviewed",
    elements,
    rank_strength: rankStrength,
    rank_accessed_at: mostRecent(elements),
    rank_confidence: confidenceForPath(companyEdge, personHop),
  };
}

function buildPendingPath(row: PendingQueueRow): WarmPath | null {
  const person = personLabel(
    one(row.subject_person) ?? one(row.candidate_person),
    row.candidate_full_name,
    row.candidate_title
  );
  if (!person) return null;
  const target =
    one(row.object_brand)?.canonical_name ??
    one(row.object_account)?.canonical_name ??
    "pending target";
  const element: WarmPathElement = {
    status: "pending",
    relationship_id: null,
    person,
    relationship_kind: row.candidate_relationship_kind,
    target_label: target,
    source_label: row.source_label,
    source_url: row.source_url,
    source_accessed_at: row.source_accessed_at,
    relationship_strength: null,
    confidence_band: row.confidence_band,
    evidence: row.candidate_evidence_snippet,
  };
  return {
    id: `pending:${row.id}`,
    status: "pending",
    elements: [element],
    rank_strength: null,
    rank_accessed_at: row.source_accessed_at,
    rank_confidence: row.candidate_relationship_confidence ?? row.candidate_person_confidence,
  };
}

function sortPaths(paths: WarmPath[]): WarmPath[] {
  return paths.sort((a, b) => {
    const strengthDelta = strengthScore(b.rank_strength) - strengthScore(a.rank_strength);
    if (strengthDelta !== 0) return strengthDelta;
    const recencyDelta =
      Date.parse(b.rank_accessed_at ?? "1970-01-01") -
      Date.parse(a.rank_accessed_at ?? "1970-01-01");
    if (recencyDelta !== 0) return recencyDelta;
    return (b.rank_confidence ?? 0) - (a.rank_confidence ?? 0);
  });
}

async function fetchBrandsForAccount(supa: ServiceClient, accountId: string): Promise<BrandRow[]> {
  const { data, error } = await supa
    .from("brands")
    .select("id, canonical_name")
    .eq("account_id", accountId)
    .eq("is_deleted", false);
  if (error) throw new Error(error.message);
  return (data as BrandRow[] | null) ?? [];
}

async function fetchCompanyEdges(
  supa: ServiceClient,
  accountId: string,
  brandIds: string[],
  limit: number
): Promise<RelationshipRow[]> {
  const rows: RelationshipRow[] = [];
  const accountRows = await supa
    .from("relationships")
    .select(REL_SELECT)
    .eq("status", "canonical")
    .eq("is_deleted", false)
    .eq("object_account_id", accountId)
    .order("source_accessed_at", { ascending: false })
    .limit(limit * 3);
  if (accountRows.error) throw new Error(accountRows.error.message);
  rows.push(...((accountRows.data as RelationshipRow[] | null) ?? []));

  if (brandIds.length > 0) {
    const brandRows = await supa
      .from("relationships")
      .select(REL_SELECT)
      .eq("status", "canonical")
      .eq("is_deleted", false)
      .in("object_brand_id", brandIds)
      .order("source_accessed_at", { ascending: false })
      .limit(limit * 3);
    if (brandRows.error) throw new Error(brandRows.error.message);
    rows.push(...((brandRows.data as RelationshipRow[] | null) ?? []));
  }

  return Array.from(new Map(rows.map((row) => [row.id, row])).values());
}

async function fetchPersonHops(
  supa: ServiceClient,
  seedPersonIds: string[],
  limit: number
): Promise<RelationshipRow[]> {
  if (seedPersonIds.length === 0) return [];
  const rows: RelationshipRow[] = [];
  const fromSeed = await supa
    .from("relationships")
    .select(REL_SELECT)
    .eq("status", "canonical")
    .eq("is_deleted", false)
    .in("subject_person_id", seedPersonIds)
    .not("object_person_id", "is", null)
    .order("source_accessed_at", { ascending: false })
    .limit(limit * 3);
  if (fromSeed.error) throw new Error(fromSeed.error.message);
  rows.push(...((fromSeed.data as RelationshipRow[] | null) ?? []));

  const toSeed = await supa
    .from("relationships")
    .select(REL_SELECT)
    .eq("status", "canonical")
    .eq("is_deleted", false)
    .in("object_person_id", seedPersonIds)
    .order("source_accessed_at", { ascending: false })
    .limit(limit * 3);
  if (toSeed.error) throw new Error(toSeed.error.message);
  rows.push(...((toSeed.data as RelationshipRow[] | null) ?? []));

  return Array.from(new Map(rows.map((row) => [row.id, row])).values());
}

async function fetchPendingRows(
  supa: ServiceClient,
  accountId: string,
  brandIds: string[],
  limit: number
): Promise<PendingQueueRow[]> {
  const rows: PendingQueueRow[] = [];
  const accountRows = await supa
    .from("relationship_review_queue")
    .select(PENDING_SELECT)
    .eq("review_status", "pending")
    .eq("candidate_object_account_id", accountId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (accountRows.error) throw new Error(accountRows.error.message);
  rows.push(...((accountRows.data as PendingQueueRow[] | null) ?? []));

  if (brandIds.length > 0) {
    const brandRows = await supa
      .from("relationship_review_queue")
      .select(PENDING_SELECT)
      .eq("review_status", "pending")
      .in("candidate_object_brand_id", brandIds)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (brandRows.error) throw new Error(brandRows.error.message);
    rows.push(...((brandRows.data as PendingQueueRow[] | null) ?? []));
  }

  return Array.from(new Map(rows.map((row) => [row.id, row])).values());
}

export async function getWarmPathsForAccount(
  accountId: string,
  options: {
    includePending?: boolean;
    countPending?: boolean;
    limit?: number;
    supa?: ServiceClient;
  } = {}
): Promise<WarmPathSummary> {
  const supa = options.supa ?? getServiceClient();
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_LIMIT, 20));
  const brands = await fetchBrandsForAccount(supa, accountId);
  const brandIds = brands.map((brand) => brand.id);
  const companyEdges = await fetchCompanyEdges(supa, accountId, brandIds, limit);
  const seedPersonIds = Array.from(
    new Set(companyEdges.map((edge) => edge.subject_person_id).filter(Boolean))
  );
  const personHops = await fetchPersonHops(supa, seedPersonIds, limit);

  const paths: WarmPath[] = [];
  for (const edge of companyEdges) {
    const direct = buildReviewedPath(edge);
    if (direct) paths.push(direct);
    for (const hop of personHops) {
      if (hop.id === edge.id) continue;
      if (hop.subject_person_id !== edge.subject_person_id && hop.object_person_id !== edge.subject_person_id) continue;
      const path = buildReviewedPath(edge, hop);
      if (path) paths.push(path);
    }
  }

  let pendingCandidateCount = 0;
  if (options.includePending || options.countPending) {
    const pendingRows = await fetchPendingRows(supa, accountId, brandIds, limit);
    pendingCandidateCount = pendingRows.length;
    if (options.includePending) {
      for (const row of pendingRows) {
        const path = buildPendingPath(row);
        if (path) paths.push(path);
      }
    }
  }

  return {
    account_id: accountId,
    brand_ids: brandIds,
    pending_candidate_count: pendingCandidateCount,
    paths: sortPaths(paths).slice(0, limit),
  };
}

export const warmPathsTestHooks = {
  sortPaths,
};
