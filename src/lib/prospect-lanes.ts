import type { RevenueProspect } from "@/types";
import { getVenueOpportunities, type VenueOpportunity } from "@/lib/venue-opportunities";

type UniverseRow = { account_id: string; universe_tier: 1 | 2 | 3; accounts: { canonical_name: string } | { canonical_name: string }[] | null };
type LinkRow = { account_id: string; item_id: string };
type ItemRow = { id: string; headline: string; ai_summary: string | null; published_at: string; source_name: string | null };

function accountName(value: UniverseRow["accounts"]): string | null {
  return Array.isArray(value) ? value[0]?.canonical_name ?? null : value?.canonical_name ?? null;
}

export function selectUniverseProspects(
  universe: UniverseRow[],
  links: LinkRow[],
  items: ItemRow[],
): RevenueProspect[] {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  const linksByAccount = new Map<string, ItemRow[]>();
  for (const link of links) {
    const item = itemsById.get(link.item_id);
    if (!item) continue;
    const rows = linksByAccount.get(link.account_id) ?? [];
    rows.push(item);
    linksByAccount.set(link.account_id, rows);
  }

  return universe.flatMap((target) => {
    const name = accountName(target.accounts);
    const item = (linksByAccount.get(target.account_id) ?? [])
      .sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
    if (!name || !item) return [];
    return [{
      item_id: item.id,
      headline: item.headline,
      ai_summary: item.ai_summary,
      published_at: item.published_at,
      source_name: item.source_name,
      account_id: target.account_id,
      account_name: name,
      lane: "universe" as const,
      universe_tier: target.universe_tier,
      basis: `Tier ${target.universe_tier} target-universe account with a linked source signal`,
    }];
  }).slice(0, 10);
}

async function getUniverseProspects(): Promise<RevenueProspect[]> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const universeResult = await supa.from("target_account_universe")
    .select("account_id, universe_tier, accounts(canonical_name)")
    .eq("active", true)
    .order("universe_tier", { ascending: true })
    .limit(50);
  if (universeResult.error) throw new Error(`Universe query failed: ${universeResult.error.message}`);
  const universe = (universeResult.data ?? []) as UniverseRow[];
  if (!universe.length) return [];
  const linksResult = await supa.from("item_account_links")
    .select("account_id, item_id")
    .in("account_id", universe.map((row) => row.account_id))
    .limit(500);
  if (linksResult.error) throw new Error(`Universe signal-link query failed: ${linksResult.error.message}`);
  const links = (linksResult.data ?? []) as LinkRow[];
  if (!links.length) return [];
  const itemsResult = await supa.from("items")
    .select("id, headline, ai_summary, published_at, source_name")
    .in("id", [...new Set(links.map((row) => row.item_id))])
    .order("published_at", { ascending: false });
  if (itemsResult.error) throw new Error(`Universe item query failed: ${itemsResult.error.message}`);
  return selectUniverseProspects(universe, links, (itemsResult.data ?? []) as ItemRow[]);
}

async function getVenueProspects(opportunities: VenueOpportunity[]): Promise<RevenueProspect[]> {
  const eligible = opportunities.filter((row) => row.source_item_id && row.account_id);
  if (!eligible.length) return [];
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const itemIds = [...new Set(eligible.map((row) => row.source_item_id!))];
  const [linksResult, itemsResult] = await Promise.all([
    supa.from("item_account_links").select("item_id, account_id").in("item_id", itemIds),
    supa.from("items").select("id, headline, ai_summary, published_at, source_name").in("id", itemIds),
  ]);
  if (linksResult.error) throw new Error(`Venue prospect-link query failed: ${linksResult.error.message}`);
  if (itemsResult.error) throw new Error(`Venue prospect item query failed: ${itemsResult.error.message}`);
  const linkKeys = new Set((linksResult.data ?? []).map((row) => `${row.item_id}:${row.account_id}`));
  const items = new Map(((itemsResult.data ?? []) as ItemRow[]).map((row) => [row.id, row]));
  return eligible.flatMap((row) => {
    if (!linkKeys.has(`${row.source_item_id}:${row.account_id}`)) return [];
    const item = items.get(row.source_item_id!);
    if (!item) return [];
    return [{
      item_id: item.id,
      headline: item.headline,
      ai_summary: item.ai_summary,
      published_at: item.published_at,
      source_name: item.source_name,
      account_id: row.account_id,
      account_name: row.brand_name,
      lane: "venue" as const,
      universe_tier: row.universe_tier,
      basis: `${row.brand_name} is ${row.designation} at ${row.property_name}`,
    }];
  }).slice(0, 10);
}

export async function getProspectLanes() {
  const { getProspectCandidates } = await import("@/lib/revenue-engine");
  const [investment, universe, opportunities] = await Promise.all([
    getProspectCandidates(),
    getUniverseProspects(),
    getVenueOpportunities(),
  ]);
  const venue = await getVenueProspects(opportunities);
  return {
    investment: investment.map((row) => ({ ...row, lane: "investment" as const })),
    universe,
    hot_leads: [] as RevenueProspect[],
    hot_leads_status: "pending buy-signals document" as const,
    venue,
    venue_opportunities: opportunities,
  };
}
