// Revenue Engine data helpers.
//
// RE-1 ships only the prospect-candidate query (LLM generators land in
// RE-2 and RE-3). Per the Spec §2.1 and §5 "Real data only" rule,
// every prospect is a real public company surfaced by the existing
// DeepIntel pipeline — specifically items where
// source_category = 'investment'.
//
// Query strategy (Codex tightener): prefer linked + recent items, but
// fall back to older investment items if recent volume is thin. Goal
// is 3-5 cards reliably. If zero exist, return [].

import { getServiceClient } from "./supabase";
import type { RevenueProspect } from "@/types";

// Spec target is 3-5 cards; we cap at 5 and let the UI render whatever
// the data layer has. If the picker comes back empty/sparse we surface
// that honestly rather than padding with fixtures.
const TARGET_MAX = 5;
const RECENT_DAYS = 30;

interface ItemRow {
  id: string;
  headline: string;
  ai_summary: string | null;
  published_at: string;
  source_name: string | null;
  source_category: string;
}

interface LinkRow {
  item_id: string;
  account_id: string;
  confidence: number | null;
  accounts: { canonical_name: string }[] | { canonical_name: string } | null;
}

function pickAccountName(field: LinkRow["accounts"]): string | null {
  if (!field) return null;
  return Array.isArray(field) ? field[0]?.canonical_name ?? null : field.canonical_name ?? null;
}

/**
 * Returns up to TARGET_MAX investment-category items as prospect
 * candidates. Linked items are preferred (they carry richer signal +
 * a canonical account name); unlinked items pad the list when needed.
 *
 * Return order: linked recent → unlinked recent → linked older →
 * unlinked older. All slices ordered newest-first.
 */
export async function getProspectCandidates(): Promise<RevenueProspect[]> {
  const supa = getServiceClient();
  const recentCutoff = new Date(Date.now() - RECENT_DAYS * 86400 * 1000).toISOString();

  // Pull a wide net of investment items, newest first. We'll classify
  // and dedupe in code rather than running 4 queries. 50 is plenty for
  // a 3-5 card UI; the table grows slowly.
  const { data: itemRows, error: itemsErr } = await supa
    .from("items")
    .select("id, headline, ai_summary, published_at, source_name, source_category")
    .eq("source_category", "investment")
    .order("published_at", { ascending: false })
    .limit(50);
  if (itemsErr) {
    console.error("[revenue-engine] items fetch error:", itemsErr.message);
    throw new Error(itemsErr.message);
  }
  const items = (itemRows as ItemRow[] | null) || [];
  if (items.length === 0) return [];

  // Pull account links for those items; we'll use the highest-confidence
  // link per item as the displayed account.
  const itemIds = items.map((it) => it.id);
  const { data: linkRows, error: linksErr } = await supa
    .from("item_account_links")
    .select("item_id, account_id, confidence, accounts(canonical_name)")
    .in("item_id", itemIds)
    .order("confidence", { ascending: false });
  if (linksErr) {
    // Non-fatal — without links we still return unlinked candidates.
    console.warn("[revenue-engine] links fetch error:", linksErr.message);
  }

  const bestLinkByItem = new Map<string, { accountId: string; accountName: string }>();
  for (const row of (linkRows as LinkRow[] | null) || []) {
    if (bestLinkByItem.has(row.item_id)) continue; // first wins (highest confidence by sort)
    const name = pickAccountName(row.accounts);
    if (!name) continue;
    bestLinkByItem.set(row.item_id, { accountId: row.account_id, accountName: name });
  }

  // Bucket by linked × recency.
  const linkedRecent: RevenueProspect[] = [];
  const unlinkedRecent: RevenueProspect[] = [];
  const linkedOlder: RevenueProspect[] = [];
  const unlinkedOlder: RevenueProspect[] = [];

  for (const it of items) {
    const link = bestLinkByItem.get(it.id);
    const recent = it.published_at >= recentCutoff;
    const card: RevenueProspect = {
      item_id: it.id,
      headline: it.headline,
      ai_summary: it.ai_summary,
      published_at: it.published_at,
      source_name: it.source_name,
      account_id: link?.accountId ?? null,
      account_name: link?.accountName ?? null,
    };
    if (link && recent) linkedRecent.push(card);
    else if (!link && recent) unlinkedRecent.push(card);
    else if (link && !recent) linkedOlder.push(card);
    else unlinkedOlder.push(card);
  }

  // Stitch in priority order, dedupe by item_id (defensive), cap at MAX.
  const ordered = [...linkedRecent, ...unlinkedRecent, ...linkedOlder, ...unlinkedOlder];
  const seen = new Set<string>();
  const out: RevenueProspect[] = [];
  for (const c of ordered) {
    if (seen.has(c.item_id)) continue;
    seen.add(c.item_id);
    out.push(c);
    if (out.length >= TARGET_MAX) break;
  }
  // If we have fewer than TARGET_MIN, that's still fine — return what we
  // have and let the UI render an empty/sparse state honestly.
  return out;
}
