// Revenue Engine data helpers.
// Workstream F preserves the investment query as one lane and permits other
// real source items only when they resolve to an active target-universe
// account. No synthetic signal rows are created for the new lanes.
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
import type { RevenueProspect, Severity, SourceCategory } from "@/types";

// RE-2 helper types — full prospect signal hydrated for the
// Implementation.md generator. Linked accounts come back ordered by
// confidence desc, capped at LINKED_ACCOUNT_CAP. Anchor accounts
// surface first when their confidence ties.
const LINKED_ACCOUNT_CAP = 5;

export interface ProspectAccountContext {
  account_id: string;
  canonical_name: string;
  industry: string | null;
  region: string | null;
  is_anchor: boolean;
  confidence: number | null;
}

export interface ProspectFullSignal {
  item: {
    id: string;
    headline: string;
    ai_summary: string | null;
    raw_summary: string | null;
    severity: Severity;
    source_category: SourceCategory;
    source_name: string | null;
    published_at: string;
    tags: string[];
    persona_relevance: string[];
  };
  accounts: ProspectAccountContext[];
}

export class ProspectNotFoundError extends Error {
  constructor(itemId: string) {
    super(`item ${itemId} not found`);
    this.name = "ProspectNotFoundError";
  }
}

export class ProspectIneligibleError extends Error {
  constructor(itemId: string, category: string) {
    super(`item ${itemId} has source_category=${category} and is not linked to an active target-universe account`);
    this.name = "ProspectIneligibleError";
  }
}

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

interface ItemFullRow {
  id: string;
  headline: string;
  ai_summary: string | null;
  raw_summary: string | null;
  severity: Severity;
  source_category: SourceCategory;
  source_name: string | null;
  published_at: string;
  tags: string[] | null;
  persona_relevance: string[] | null;
}

interface AccountFullJoinRow {
  account_id: string;
  confidence: number | null;
  accounts:
    | { id: string; canonical_name: string; industry: string | null; region: string | null; is_anchor: boolean | null }
    | { id: string; canonical_name: string; industry: string | null; region: string | null; is_anchor: boolean | null }[]
    | null;
}

function pickAccount(field: AccountFullJoinRow["accounts"]) {
  if (!field) return null;
  return Array.isArray(field) ? field[0] ?? null : field;
}

/**
 * Hydrate the full signal for a single item: the item record itself
 * plus all linked accounts ordered by confidence desc (anchors first
 * on confidence ties), capped at LINKED_ACCOUNT_CAP.
 *
 * Throws ProspectNotFoundError if the item doesn't exist, and
 * ProspectIneligibleError unless it is an investment-category item or resolves
 * to an active target-universe account.
 * Both are converted to clean HTTP responses by the route.
 */
export async function getProspectFullSignal(itemId: string): Promise<ProspectFullSignal> {
  const supa = getServiceClient();

  const { data: itemRow, error: itemErr } = await supa
    .from("items")
    .select("id, headline, ai_summary, raw_summary, severity, source_category, source_name, published_at, tags, persona_relevance")
    .eq("id", itemId)
    .maybeSingle();
  if (itemErr) {
    throw new Error(`item fetch error: ${itemErr.message}`);
  }
  if (!itemRow) {
    throw new ProspectNotFoundError(itemId);
  }
  const item = itemRow as ItemFullRow;
  const { data: linkRows, error: linksErr } = await supa
    .from("item_account_links")
    .select("account_id, confidence, accounts(id, canonical_name, industry, region, is_anchor)")
    .eq("item_id", itemId)
    .order("confidence", { ascending: false });
  if (linksErr) {
    // Non-fatal; we still return the item with no accounts attached.
    console.warn("[revenue-engine] linked accounts fetch error:", linksErr.message);
  }

  const accounts: ProspectAccountContext[] = ((linkRows as AccountFullJoinRow[] | null) || [])
    .map((row) => {
      const acct = pickAccount(row.accounts);
      if (!acct) return null;
      return {
        account_id: acct.id,
        canonical_name: acct.canonical_name,
        industry: acct.industry,
        region: acct.region,
        is_anchor: !!acct.is_anchor,
        confidence: row.confidence,
      };
    })
    .filter((x): x is ProspectAccountContext => x !== null);

  // Workstream F keeps investment signals eligible and adds a narrow,
  // evidence-backed path for other real source items: the item must resolve to
  // an account explicitly present in the active target-universe overlay.
  if (item.source_category !== "investment") {
    if (!accounts.length) throw new ProspectIneligibleError(itemId, item.source_category);
    const universe = await supa
      .from("target_account_universe")
      .select("account_id")
      .eq("active", true)
      .in("account_id", accounts.map((account) => account.account_id))
      .limit(1);
    if (universe.error) throw new Error(`target universe eligibility error: ${universe.error.message}`);
    if (!universe.data?.length) throw new ProspectIneligibleError(itemId, item.source_category);
  }

  // Anchors-first on confidence ties; otherwise preserve the
  // confidence-desc ordering Postgres already gave us.
  accounts.sort((a, b) => {
    const ca = a.confidence ?? 0;
    const cb = b.confidence ?? 0;
    if (cb !== ca) return cb - ca;
    if (a.is_anchor !== b.is_anchor) return a.is_anchor ? -1 : 1;
    return 0;
  });

  return {
    item: {
      id: item.id,
      headline: item.headline,
      ai_summary: item.ai_summary,
      raw_summary: item.raw_summary,
      severity: item.severity,
      source_category: item.source_category,
      source_name: item.source_name,
      published_at: item.published_at,
      tags: item.tags ?? [],
      persona_relevance: item.persona_relevance ?? [],
    },
    accounts: accounts.slice(0, LINKED_ACCOUNT_CAP),
  };
}
