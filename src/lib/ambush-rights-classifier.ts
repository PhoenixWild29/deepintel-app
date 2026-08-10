import { createHash, randomUUID } from "node:crypto";
import type {
  AmbushRightsStrength,
  BrandVertical,
  ExclusiveCategory,
  RightsTerritory,
} from "@/types";
import { matchCanonicalEntity } from "./activation-classifier";
import { getServiceClient } from "./supabase";

type ServiceClient = ReturnType<typeof getServiceClient>;
type EntityRow = { id: string; canonical_name: string; aliases: string[] | null };
type BrandRow = EntityRow & { vertical: BrandVertical | null };
type SignalRow = {
  id: string;
  category_id: string;
  ambusher: string;
  source_item_id: string | null;
  resolved_brand_id: string | null;
  resolved_property_id: string | null;
  market: RightsTerritory | null;
};
export type RightsSponsorship = {
  id: string;
  brand_id: string;
  property_id: string;
  status: string;
  is_category_exclusive: boolean;
  exclusive_category: ExclusiveCategory | null;
  territory: RightsTerritory | null;
  is_deleted: boolean;
};

export interface RightsAssessmentStats {
  scanned: number;
  resolved: number;
  unresolved: number;
  assessed: number;
  unchanged: number;
  weak: number;
  strong: number;
  strongest: number;
  errors: number;
  correlation_id: string;
}

const VERTICALS = new Set<BrandVertical>([
  "financial_services", "beverages", "automotive", "tech", "consumer_goods",
  "telecom", "retail", "healthcare", "pharma", "airlines", "hotels",
  "insurance", "food", "apparel", "gaming", "media", "energy", "crypto", "other",
]);
const REFINEMENTS: Partial<Record<ExclusiveCategory, BrandVertical>> = {
  payments: "financial_services", banking: "financial_services", credit_card: "financial_services",
  wireless_carrier: "telecom", beer: "beverages", soft_drink: "beverages",
  energy_drink: "beverages", qsr: "food",
};
const TERRITORY_GROUPS: Partial<Record<RightsTerritory, RightsTerritory[]>> = {
  north_america: ["us", "ca", "mx"],
  emea: ["uk", "eu", "mena"],
};

function categoryVertical(category: ExclusiveCategory | null): BrandVertical | null {
  if (!category) return null;
  return REFINEMENTS[category] ?? (VERTICALS.has(category as BrandVertical) ? category as BrandVertical : null);
}

export function territoryContains(
  territory: RightsTerritory | null,
  market: RightsTerritory | null,
): boolean {
  if (!market) return false;
  if (territory === null || territory === "global" || territory === "worldwide") return true;
  return territory === market || (TERRITORY_GROUPS[territory]?.includes(market) ?? false);
}

export function gradeRightsConflict(input: {
  brandId: string;
  brandVertical: BrandVertical | null;
  propertyId: string;
  market: RightsTerritory | null;
  sponsorships: RightsSponsorship[];
  failSoft?: boolean;
}): {
  strength: AmbushRightsStrength;
  sponsorshipId: string | null;
  conflictCategory: ExclusiveCategory | null;
  reasoning: string;
} {
  if (input.failSoft) {
    return { strength: "weak", sponsorshipId: null, conflictCategory: null,
      reasoning: "Rights data was unavailable, so rights strength remains weak for human review." };
  }
  const matches = input.sponsorships.filter((row) =>
    !row.is_deleted && row.status === "active" && row.property_id === input.propertyId
    && row.brand_id !== input.brandId && row.is_category_exclusive
    && categoryVertical(row.exclusive_category) === input.brandVertical
    && input.brandVertical !== null
  ).sort((a, b) => {
    const rank = (row: RightsSponsorship) => territoryContains(row.territory, input.market) ? 2 : 1;
    return rank(b) - rank(a) || a.id.localeCompare(b.id);
  });
  const conflict = matches[0];
  if (!conflict) {
    return { strength: "weak", sponsorshipId: null, conflictCategory: null,
      reasoning: "No category-exclusive sponsorship on record matches this resolved brand vertical and property; rights strength remains weak." };
  }
  const covered = territoryContains(conflict.territory, input.market);
  const strength: AmbushRightsStrength = covered ? "strongest" : "strong";
  const territoryNote = input.market === null
    ? "The activation market is unknown, so rights strength is capped at strong."
    : covered
      ? "The recorded sponsorship territory contains the resolved activation market."
      : "The recorded sponsorship territory does not contain the resolved activation market, so rights strength remains strong.";
  return { strength, sponsorshipId: conflict.id, conflictCategory: conflict.exclusive_category,
    reasoning: `Category-exclusive conflict with sponsorship ${conflict.id} in ${conflict.exclusive_category}. ${territoryNote}` };
}

function stats(): RightsAssessmentStats {
  return { scanned: 0, resolved: 0, unresolved: 0, assessed: 0, unchanged: 0,
    weak: 0, strong: 0, strongest: 0, errors: 0, correlation_id: randomUUID() };
}

function fingerprint(signal: SignalRow, vertical: BrandVertical | null, result: ReturnType<typeof gradeRightsConflict>): string {
  return createHash("sha256").update(JSON.stringify({
    brand: signal.resolved_brand_id, property: signal.resolved_property_id,
    market: signal.market, vertical, strength: result.strength,
    sponsorship: result.sponsorshipId, category: result.conflictCategory,
  })).digest("hex");
}

function storedBasisFingerprint(stateFingerprint: string, predecessorId: string | null): string {
  return `${stateFingerprint}:${predecessorId ?? "root"}`;
}

function basisMatchesState(storedFingerprint: string, stateFingerprint: string): boolean {
  // Pre-PR-4 rows contain the state hash alone. New rows suffix the predecessor
  // so an A -> B -> A transition remains append-only without defeating the
  // existing uniqueness index. The prefix still makes an immediate rerun a no-op.
  return storedFingerprint === stateFingerprint
    || storedFingerprint.startsWith(`${stateFingerprint}:`);
}

async function audit(supa: ServiceClient, result: RightsAssessmentStats, itemCount: number, durationMs: number) {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "ambush_rights_classifier", tool: "assess_ambush_rights",
      args: { ...result, item_count: itemCount, duration_ms: durationMs }, security_flags: [],
    });
    if (error) console.warn("[ambush_rights_classifier] audit:", error.message);
  } catch (error: unknown) {
    console.warn("[ambush_rights_classifier] audit threw:", error instanceof Error ? error.message : String(error));
  }
}

async function assessAmbushRights(
  idColumn: "source_item_id" | "id",
  inputIds: string[],
  supa: ServiceClient,
): Promise<RightsAssessmentStats> {
  const started = Date.now();
  const result = stats();
  const ids = [...new Set(inputIds.filter(Boolean))];
  if (ids.length === 0) {
    await audit(supa, result, 0, Date.now() - started);
    return result;
  }
  try {
    const [signalsRes, categoriesRes, brandsRes, propertiesRes] = await Promise.all([
      supa.from("ambush_signals").select("id, category_id, ambusher, source_item_id, resolved_brand_id, resolved_property_id, market").in(idColumn, ids),
      supa.from("ambush_categories").select("id, property"),
      supa.from("brands").select("id, canonical_name, aliases, vertical").eq("is_deleted", false),
      supa.from("properties").select("id, canonical_name, aliases").eq("is_deleted", false),
    ]);
    if (signalsRes.error || categoriesRes.error || brandsRes.error || propertiesRes.error) {
      result.errors++;
      await audit(supa, result, ids.length, Date.now() - started);
      return result;
    }
    const categories = new Map(((categoriesRes.data ?? []) as Array<{ id: string; property: string }>).map((c) => [c.id, c.property]));
    const brands = (brandsRes.data ?? []) as BrandRow[];
    const properties = (propertiesRes.data ?? []) as EntityRow[];
    for (const raw of (signalsRes.data ?? []) as SignalRow[]) {
      result.scanned++;
      const brand = raw.resolved_brand_id
        ? brands.find((row) => row.id === raw.resolved_brand_id) ?? null
        : matchCanonicalEntity(raw.ambusher, brands)?.row ?? null;
      const propertyName = categories.get(raw.category_id);
      const property = raw.resolved_property_id
        ? properties.find((row) => row.id === raw.resolved_property_id) ?? null
        : propertyName ? matchCanonicalEntity(propertyName, properties)?.row ?? null : null;
      if (!brand || !property) { result.unresolved++; continue; }

      const signal = { ...raw, resolved_brand_id: brand.id, resolved_property_id: property.id };
      if (raw.resolved_brand_id !== brand.id || raw.resolved_property_id !== property.id) {
        const resolution = await supa.from("ambush_signals")
          .update({ resolved_brand_id: brand.id, resolved_property_id: property.id }).eq("id", raw.id);
        if (resolution.error) { result.errors++; continue; }
      }
      result.resolved++;

      let sponsorships: RightsSponsorship[] = [];
      let ladderFailed = false;
      try {
        const sponsorshipsRes = await supa.from("sponsorships")
          .select("id, brand_id, property_id, status, is_category_exclusive, exclusive_category, territory, is_deleted")
          .eq("property_id", property.id).eq("is_deleted", false);
        if (sponsorshipsRes.error) {
          ladderFailed = true;
          result.errors++;
        } else sponsorships = (sponsorshipsRes.data ?? []) as RightsSponsorship[];
      } catch {
        ladderFailed = true;
        result.errors++;
      }
      const graded = gradeRightsConflict({ brandId: brand.id, brandVertical: brand.vertical,
        propertyId: property.id, market: signal.market,
        sponsorships, failSoft: ladderFailed });
      const stateBasis = fingerprint(signal, brand.vertical, graded);
      const prior = await supa.from("ambush_rights_assessments")
        .select("id, basis_fingerprint").eq("ambush_signal_id", signal.id)
        .eq("is_deleted", false).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!prior.error && prior.data
        && basisMatchesState(prior.data.basis_fingerprint, stateBasis)) {
        result.unchanged++;
        continue;
      }
      if (prior.error) result.errors++;
      const basis = storedBasisFingerprint(stateBasis, prior.data?.id ?? null);
      const inserted = await supa.from("ambush_rights_assessments").insert({
        ambush_signal_id: signal.id, is_ambush_candidate: true,
        proposed_strength: graded.strength, conflicting_sponsorship_id: graded.sponsorshipId,
        conflict_category: graded.conflictCategory, reasoning: graded.reasoning,
        review_status: "review_pending", reviewed_by_persona_id: null, reviewed_at: null,
        supersedes_assessment_id: prior.data?.id ?? null, basis_fingerprint: basis,
        correlation_id: result.correlation_id, is_deleted: false,
      });
      if (inserted.error) {
        if (inserted.error.code === "23505") result.unchanged++;
        else result.errors++;
        continue;
      }
      result.assessed++;
      result[graded.strength]++;
    }
  } catch (error: unknown) {
    result.errors++;
    console.warn("[ambush_rights_classifier] threw:", error instanceof Error ? error.message : String(error));
  }
  await audit(supa, result, ids.length, Date.now() - started);
  return result;
}

export async function assessAmbushRightsForItems(
  itemIds: string[],
  supa: ServiceClient = getServiceClient(),
): Promise<RightsAssessmentStats> {
  return assessAmbushRights("source_item_id", itemIds, supa);
}

export async function reassessAmbushRightsForSignals(
  signalIds: string[],
  supa: ServiceClient = getServiceClient(),
): Promise<RightsAssessmentStats> {
  return assessAmbushRights("id", signalIds, supa);
}
