import type {
  ExclusiveCategory,
  PropertyRightsRole,
  RightsHolderKind,
  RightsTerritory,
} from "@/types";
import { reassessAmbushRightsForSignals } from "./ambush-rights-classifier";
import { getServiceClient } from "./supabase";

type ServiceClient = ReturnType<typeof getServiceClient>;

export const RIGHTS_TERRITORIES: RightsTerritory[] = [
  "global", "worldwide", "us", "ca", "mx", "uk", "eu", "emea",
  "apac", "latam", "mena", "north_america", "other",
];
export const EXCLUSIVE_CATEGORIES: ExclusiveCategory[] = [
  "financial_services", "beverages", "automotive", "tech", "consumer_goods",
  "telecom", "retail", "healthcare", "pharma", "airlines", "hotels",
  "insurance", "food", "apparel", "gaming", "media", "energy", "crypto",
  "other", "payments", "banking", "credit_card", "wireless_carrier", "beer",
  "soft_drink", "energy_drink", "qsr",
];

type RightsReviewRow = {
  id: string;
  review_status: string;
  supersedes_assessment_id: string | null;
};

export function currentPendingRightsAssessments<T extends RightsReviewRow>(rows: T[]): T[] {
  const supersededIds = new Set(
    rows.map((row) => row.supersedes_assessment_id).filter(Boolean)
  );
  return rows.filter(
    (row) => row.review_status === "review_pending" && !supersededIds.has(row.id)
  );
}

async function audit(
  db: ServiceClient,
  personaId: string,
  tool: string,
  ids: Record<string, string | boolean | null>,
) {
  const { error } = await db.from("audit_log").insert({
    agent_id: "rights_admin", tool,
    args: { reviewer_persona_id: personaId, ...ids }, security_flags: [],
  });
  if (error) throw new Error(`rights audit: ${error.message}`);
}

export async function getRightsAdminSnapshot(db: ServiceClient = getServiceClient()) {
  const [holders, edges, sponsorships, signals, categories, assessments, unavailable] = await Promise.all([
    db.from("rights_holders").select("*").eq("is_deleted", false).order("canonical_name"),
    db.from("property_rights").select("*, properties(canonical_name), rights_holders(canonical_name)")
      .eq("is_deleted", false).order("created_at"),
    db.from("sponsorships").select(
      "id, brand_id, property_id, status, is_category_exclusive, exclusive_category, territory, territory_note, exclusivity_source_url, exclusivity_source_label, exclusivity_source_accessed_at, brands(canonical_name), properties(canonical_name)"
    ).eq("is_deleted", false).order("created_at"),
    // Deliberately omit geography. Controlled market is a separate admin fact.
    db.from("ambush_signals").select("id, category_id, ambusher, headline, grade, market")
      .order("created_at", { ascending: false }),
    db.from("ambush_categories").select("id, property").order("sort_order"),
    db.from("ambush_rights_assessments")
      .select("id, ambush_signal_id, proposed_strength, conflict_category, reasoning, review_status, supersedes_assessment_id, created_at")
      .eq("is_deleted", false).order("created_at", { ascending: false }),
    db.from("ambush_rights_assessments").select("id", { count: "exact", head: true })
      .eq("reasoning", "Rights data was unavailable, so rights strength remains weak for human review.")
      .eq("is_deleted", false),
  ]);
  const failed = [holders, edges, sponsorships, signals, categories, assessments, unavailable]
    .find((result) => result.error)?.error;
  if (failed) throw new Error(`rights admin snapshot: ${failed.message}`);
  const pendingAssessments = currentPendingRightsAssessments(assessments.data ?? []);
  return {
    rights_holders: holders.data ?? [], property_rights: edges.data ?? [],
    sponsorships: sponsorships.data ?? [], signals: signals.data ?? [],
    rights_assessments: assessments.data ?? [],
    rights_territories: RIGHTS_TERRITORIES,
    pending_rights_assessments: pendingAssessments,
    diagnostics: {
      category_property_values: categories.data ?? [],
      rights_data_unavailable_assessment_count: unavailable.count ?? 0,
      pending_rights_assessment_count: pendingAssessments.length,
    },
  };
}

export async function reviewAmbushRightsAssessment(
  assessmentId: string,
  decision: "confirm" | "reject",
  personaId: string,
  db: ServiceClient = getServiceClient(),
): Promise<boolean> {
  const { data, error } = await db.rpc("admin_review_ambush_rights_assessment", {
    p_assessment_id: assessmentId,
    p_review_status: decision === "confirm" ? "confirmed" : "rejected",
    p_reviewer_persona_id: personaId,
  });
  if (error) throw error;
  return data === true;
}

export async function saveRightsHolder(input: {
  id?: string; canonical_name: string; aliases: string[];
  holder_kind: RightsHolderKind | null; country: string | null;
  region: string | null; public_website: string | null; notes: string | null;
  account_id: string | null;
}, personaId: string, db: ServiceClient = getServiceClient()) {
  const { id, ...fields } = input;
  const values = id ? fields : { ...fields, is_deleted: false, created_by_persona_id: personaId };
  const query = id
    ? db.from("rights_holders").update(values).eq("id", id).eq("is_deleted", false)
    : db.from("rights_holders").insert(values);
  const { data, error } = await query.select("*").single();
  if (error) throw error;
  await audit(db, personaId, id ? "update_rights_holder" : "create_rights_holder",
    { rights_holder_id: data.id });
  return data;
}

export async function savePropertyRight(input: {
  id?: string; property_id: string; rights_holder_id: string;
  role: PropertyRightsRole; is_primary: boolean; source_url: string;
  source_label: string | null; source_accessed_at: string | null;
}, personaId: string, db: ServiceClient = getServiceClient()) {
  const { id, ...fields } = input;
  const values = id ? fields : { ...fields, is_deleted: false, created_by_persona_id: personaId };
  const query = id
    ? db.from("property_rights").update(values).eq("id", id).eq("is_deleted", false)
    : db.from("property_rights").insert(values);
  const { data, error } = await query.select("*").single();
  if (error) throw error;
  await audit(db, personaId, id ? "update_property_right" : "create_property_right",
    { property_right_id: data.id, property_id: input.property_id,
      rights_holder_id: input.rights_holder_id });
  return data;
}

export async function setSponsorshipExclusivity(input: {
  sponsorship_id: string; is_category_exclusive: boolean;
  exclusive_category: ExclusiveCategory | null; territory: RightsTerritory | null;
  territory_note: string | null; exclusivity_source_url: string;
  exclusivity_source_label: string | null; exclusivity_source_accessed_at: string | null;
}, personaId: string, db: ServiceClient = getServiceClient()) {
  const { sponsorship_id, ...values } = input;
  const { data, error } = await db.from("sponsorships").update(values)
    .eq("id", sponsorship_id).eq("is_deleted", false).select("*").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  await audit(db, personaId, "set_sponsorship_exclusivity", {
    sponsorship_id, is_category_exclusive: input.is_category_exclusive,
    exclusive_category: input.exclusive_category, territory: input.territory,
  });
  return data;
}

export async function setAmbushSignalMarket(
  signalId: string,
  market: RightsTerritory | null,
  personaId: string,
  db: ServiceClient = getServiceClient(),
  reassess: typeof reassessAmbushRightsForSignals = reassessAmbushRightsForSignals,
) {
  const { data, error } = await db.from("ambush_signals").update({ market })
    .eq("id", signalId).select("id, market").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  await audit(db, personaId, "set_ambush_signal_market", { signal_id: signalId, market });
  const reassessment = await reassess([signalId], db);
  return { signal: data, reassessment };
}
