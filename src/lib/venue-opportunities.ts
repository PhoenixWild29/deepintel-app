import type { CitedDigestLine } from "@/lib/sales-intel-digest";
import { internalOrSeededProvenance } from "@/lib/digest-provenance";

export interface VenueOpportunity {
  sponsorship_id: string;
  property_id: string;
  property_name: string;
  brand_id: string;
  brand_name: string;
  account_id: string | null;
  universe_tier: 1 | 2 | 3 | null;
  designation: string;
  source_item_id: string | null;
  source_name: string;
  source_url: string | null;
  source_date: string;
}

export interface VenueSponsorshipRow {
  id: string;
  property_id: string;
  designation: string;
  source_item_ids: string[] | null;
  updated_at: string;
  brand: { id: string; canonical_name: string; account_id: string | null; is_deleted?: boolean };
}

export function rankVenueOpportunities(
  rows: VenueSponsorshipRow[],
  venueNames: Map<string, string>,
  accountTiers: Map<string, 1 | 2 | 3>,
  currentClientAccountIds: Set<string>,
): VenueOpportunity[] {
  return rows
    .filter((row) => venueNames.has(row.property_id) && !row.brand.is_deleted)
    .filter((row) => !row.brand.account_id || !currentClientAccountIds.has(row.brand.account_id))
    .map((row) => ({
      sponsorship_id: row.id,
      property_id: row.property_id,
      property_name: venueNames.get(row.property_id)!,
      brand_id: row.brand.id,
      brand_name: row.brand.canonical_name,
      account_id: row.brand.account_id,
      universe_tier: row.brand.account_id ? accountTiers.get(row.brand.account_id) ?? null : null,
      designation: row.designation.replaceAll("_", " "),
      source_item_id: row.source_item_ids?.[0] ?? null,
      source_name: "DeepIntel entity graph",
      source_url: null,
      source_date: row.updated_at.slice(0, 10),
    }))
    .sort((a, b) => (a.universe_tier ?? 4) - (b.universe_tier ?? 4) || a.brand_name.localeCompare(b.brand_name));
}

function one<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? value[0] ?? null : value;
}

export async function getVenueOpportunities(): Promise<VenueOpportunity[]> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const [venueResult, universeResult, clientResult] = await Promise.all([
    supa.from("sportsbiz_venue_reference")
      .select("property_id, display_name")
      .eq("active", true)
      .eq("review_status", "confirmed"),
    supa.from("target_account_universe")
      .select("account_id, universe_tier")
      .eq("active", true),
    supa.from("accounts").select("id").eq("is_anchor", true),
  ]);
  for (const result of [venueResult, universeResult, clientResult]) {
    if (result.error) throw new Error(`Venue opportunity query failed: ${result.error.message}`);
  }

  const venueNames = new Map((venueResult.data ?? []).map((row) => [row.property_id, row.display_name]));
  if (!venueNames.size) return [];
  const sponsorshipResult = await supa.from("sponsorships")
    .select("id, property_id, designation, source_item_ids, updated_at, brands(id, canonical_name, account_id, is_deleted)")
    .in("property_id", [...venueNames.keys()])
    .eq("status", "active")
    .eq("is_deleted", false);
  if (sponsorshipResult.error) throw new Error(`Venue sponsorship query failed: ${sponsorshipResult.error.message}`);

  const rows: VenueSponsorshipRow[] = (sponsorshipResult.data ?? []).flatMap((row) => {
    const brand = one(row.brands);
    return brand ? [{
      id: row.id,
      property_id: row.property_id,
      designation: row.designation,
      source_item_ids: row.source_item_ids,
      updated_at: row.updated_at,
      brand,
    }] : [];
  });
  const tiers = new Map((universeResult.data ?? []).map((row) => [row.account_id, row.universe_tier as 1 | 2 | 3]));
  const clients = new Set((clientResult.data ?? []).map((row) => row.id));
  const opportunities = rankVenueOpportunities(rows, venueNames, tiers, clients);

  const sourceIds = [...new Set(opportunities.map((row) => row.source_item_id).filter((id): id is string => Boolean(id)))];
  if (sourceIds.length) {
    const sources = await supa.from("items").select("id, source_name, source, url, published_at").in("id", sourceIds);
    if (sources.error) throw new Error(`Venue source query failed: ${sources.error.message}`);
    const byId = new Map((sources.data ?? []).map((row) => [row.id, row]));
    for (const opportunity of opportunities) {
      const source = opportunity.source_item_id ? byId.get(opportunity.source_item_id) : null;
      if (source) {
        opportunity.source_name = source.source_name || source.source || opportunity.source_name;
        opportunity.source_url = source.url || null;
        opportunity.source_date = source.published_at?.slice(0, 10) || opportunity.source_date;
      }
    }
  }
  return opportunities;
}

export function venueOpportunitiesToDigestLines(opportunities: VenueOpportunity[]): CitedDigestLine[] {
  return opportunities.slice(0, 10).map((row) => ({
    text: `${row.brand_name} (${row.universe_tier ? `Tier ${row.universe_tier}` : "unranked"}) is ${row.designation} at ${row.property_name}`,
    sourceName: row.source_name,
    date: row.source_date,
    provenance: internalOrSeededProvenance({
      url: row.source_url,
      publisher: row.source_name,
    }),
  }));
}
