// Aggregator for the per-item sales context payload. Reads from
// item_account_links + item_owner_recommendations + accounts +
// profiles. No writes. Used by the GET endpoint and (later) any UI
// hydration paths.

import { getServiceClient } from "./supabase";
import type { PersonaId } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

export interface SalesContextAccount {
  account_id: string;
  name: string;
  confidence: number;
  link_type: string;
}

export interface SalesContextOwner {
  user_id: PersonaId;
  name: string;
  confidence: number;
  source: string;
  reason: string | null;
}

export interface SalesContext {
  item_id: string;
  accounts: SalesContextAccount[];
  recommended_owner: SalesContextOwner | null;
}

function emptySalesContext(itemId: string): SalesContext {
  return { item_id: itemId, accounts: [], recommended_owner: null };
}

function emptySalesContextBulk(itemIds: string[]): Record<string, SalesContext> {
  return Object.fromEntries(itemIds.map((id) => [id, emptySalesContext(id)]));
}

interface LinkRow {
  account_id: string;
  link_type: string;
  confidence: number;
  // Supabase typegen models foreign-table joins as arrays even for
  // many-to-one FKs. Accept either shape.
  accounts: { canonical_name: string }[] | { canonical_name: string } | null;
}

function pickAccountName(field: LinkRow["accounts"]): string | null {
  if (!field) return null;
  if (Array.isArray(field)) return field[0]?.canonical_name ?? null;
  return field.canonical_name ?? null;
}

interface RecRow {
  recommended_user_id: PersonaId | null;
  recommended_owner_source: string;
  confidence: number;
  reason: string | null;
}

interface ProfileRow {
  user_id: PersonaId;
  name: string;
}

export async function getSalesContext(
  itemId: string,
  supa: ServiceClient = getServiceClient()
): Promise<SalesContext> {
  const [linksRes, recRes] = await Promise.all([
    supa
      .from("item_account_links")
      .select("account_id, link_type, confidence, accounts(canonical_name)")
      .eq("item_id", itemId)
      .order("confidence", { ascending: false }),
    supa
      .from("item_owner_recommendations")
      .select("recommended_user_id, recommended_owner_source, confidence, reason")
      .eq("item_id", itemId)
      .maybeSingle(),
  ]);

  if (linksRes.error || recRes.error) {
    const msg = linksRes.error?.message || recRes.error?.message || "unknown query error";
    console.warn(`[sales-context] item ${itemId} context query error: ${msg}`);
    return emptySalesContext(itemId);
  }

  const accounts: SalesContextAccount[] = ((linksRes.data as LinkRow[] | null) || [])
    .map((r) => {
      const name = pickAccountName(r.accounts);
      if (!name) return null;
      return {
        account_id: r.account_id,
        name,
        confidence: Number(r.confidence ?? 0),
        link_type: r.link_type,
      };
    })
    .filter((x): x is SalesContextAccount => x !== null);

  let recommendedOwner: SalesContextOwner | null = null;
  const rec = recRes.data as RecRow | null;
  if (rec?.recommended_user_id) {
    const { data: profile, error: profileErr } = await supa
      .from("profiles")
      .select("user_id, name")
      .eq("user_id", rec.recommended_user_id)
      .maybeSingle();
    if (profileErr) {
      console.warn(`[sales-context] item ${itemId} profile query error: ${profileErr.message}`);
      return emptySalesContext(itemId);
    }
    const profileRow = profile as ProfileRow | null;
    recommendedOwner = {
      user_id: rec.recommended_user_id,
      name: profileRow?.name || rec.recommended_user_id,
      confidence: Number(rec.confidence ?? 0),
      source: rec.recommended_owner_source,
      reason: rec.reason,
    };
  }

  return {
    item_id: itemId,
    accounts,
    recommended_owner: recommendedOwner,
  };
}

/**
 * Bulk version — fetch sales context for many item IDs in two queries
 * (links + recs) plus one profiles lookup. Used by the feed/briefing
 * routes to hydrate cards without N+1.
 */
export async function getSalesContextBulk(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<Record<string, SalesContext>> {
  const out: Record<string, SalesContext> = {};
  if (itemIds.length === 0) return out;

  const BATCH = 50;
  const allLinks: (LinkRow & { item_id: string })[] = [];
  const allRecs: (RecRow & { item_id: string })[] = [];

  for (let i = 0; i < itemIds.length; i += BATCH) {
    const chunk = itemIds.slice(i, i + BATCH);
    const [linksRes, recsRes] = await Promise.all([
      supa
        .from("item_account_links")
        .select("item_id, account_id, link_type, confidence, accounts(canonical_name)")
        .in("item_id", chunk)
        .order("confidence", { ascending: false }),
      supa
        .from("item_owner_recommendations")
        .select("item_id, recommended_user_id, recommended_owner_source, confidence, reason")
        .in("item_id", chunk),
    ]);
    if (linksRes.error || recsRes.error) {
      const msg = linksRes.error?.message || recsRes.error?.message || "unknown query error";
      console.warn(`[sales-context] bulk context query error: ${msg}`);
      return emptySalesContextBulk(itemIds);
    }
    for (const r of (linksRes.data as (LinkRow & { item_id: string })[] | null) || []) {
      allLinks.push(r);
    }
    for (const r of (recsRes.data as (RecRow & { item_id: string })[] | null) || []) {
      allRecs.push(r);
    }
  }

  const personaIds = new Set<PersonaId>();
  for (const r of allRecs) {
    if (r.recommended_user_id) personaIds.add(r.recommended_user_id);
  }
  const profileMap = new Map<PersonaId, string>();
  if (personaIds.size > 0) {
    const { data: profiles, error: profilesErr } = await supa
      .from("profiles")
      .select("user_id, name")
      .in("user_id", Array.from(personaIds));
    if (profilesErr) {
      console.warn(`[sales-context] bulk profile query error: ${profilesErr.message}`);
      return emptySalesContextBulk(itemIds);
    }
    for (const p of (profiles as ProfileRow[] | null) || []) {
      profileMap.set(p.user_id, p.name);
    }
  }

  for (const id of itemIds) {
    out[id] = { item_id: id, accounts: [], recommended_owner: null };
  }
  for (const link of allLinks) {
    const name = pickAccountName(link.accounts);
    if (!name) continue;
    const ctx = out[link.item_id];
    if (!ctx) continue;
    ctx.accounts.push({
      account_id: link.account_id,
      name,
      confidence: Number(link.confidence ?? 0),
      link_type: link.link_type,
    });
  }
  for (const rec of allRecs) {
    if (!rec.recommended_user_id) continue;
    const ctx = out[rec.item_id];
    if (!ctx) continue;
    ctx.recommended_owner = {
      user_id: rec.recommended_user_id,
      name: profileMap.get(rec.recommended_user_id) || rec.recommended_user_id,
      confidence: Number(rec.confidence ?? 0),
      source: rec.recommended_owner_source,
      reason: rec.reason,
    };
  }

  return out;
}
