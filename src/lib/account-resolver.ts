// Heuristic account resolver. Scans an item's headline + ai_summary
// for word-boundary matches against the canonical_name (and aliases) of
// every account in the `accounts` table, and writes hits into
// `item_account_links`. Pure heuristic — no LLM, no fuzzy matching
// (pg_trgm deferred per the PR-1 plan).
//
// Word-boundary only: "ESPN" matches "ESPN" or "ESPN's", but NOT
// "Espnola" — precision over recall, since this output drives a visible
// chip on every card.

import { getServiceClient } from "./supabase";

type ServiceClient = ReturnType<typeof getServiceClient>;

interface AccountRow {
  id: string;
  canonical_name: string;
}

interface ResolveTarget {
  id: string;
  headline: string;
  ai_summary: string | null;
}

export interface ResolveStats {
  items_scanned: number;
  links_inserted: number;
  errors: number;
}

const LINK_BATCH = 50;

/**
 * Build a regex that matches the canonical name as a whole word/phrase,
 * case-insensitive. We escape regex metacharacters so names like "T-Mobile"
 * or "AT&T" can't accidentally turn into character classes.
 */
function buildMatcher(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // \b doesn't fire next to "&" or "-" in JS regex; use lookaround on
  // non-word-or-punctuation boundaries to keep multi-token names working
  // (e.g. "AT&T", "T-Mobile").
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i");
}

/**
 * Resolve a batch of items against the live accounts table. Inserts
 * link rows with resolver = 'heuristic'. Idempotent because of the
 * unique(item_id, account_id, link_type) constraint — re-running the
 * same item over the same account is a no-op via upsert.
 */
export async function resolveAccountsForItems(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<ResolveStats> {
  const stats: ResolveStats = { items_scanned: 0, links_inserted: 0, errors: 0 };
  if (itemIds.length === 0) return stats;

  const { data: accountRows, error: accountErr } = await supa
    .from("accounts")
    .select("id, canonical_name");
  if (accountErr) {
    console.warn("[account-resolver] accounts fetch error:", accountErr.message);
    return { ...stats, errors: 1 };
  }
  const accounts = (accountRows as AccountRow[] | null) || [];
  if (accounts.length === 0) return stats;

  const matchers = accounts.map((a) => ({ id: a.id, re: buildMatcher(a.canonical_name) }));

  // Pull the items' headline + ai_summary in chunks to stay under the
  // PostgREST URL cap.
  const ITEM_BATCH = 50;
  const links: { item_id: string; account_id: string; link_type: string; confidence: number; resolver: string }[] = [];

  for (let i = 0; i < itemIds.length; i += ITEM_BATCH) {
    const chunk = itemIds.slice(i, i + ITEM_BATCH);
    const { data, error } = await supa
      .from("items")
      .select("id, headline, ai_summary")
      .in("id", chunk);
    if (error) {
      console.warn(`[account-resolver] items fetch chunk ${i}: ${error.message}`);
      stats.errors++;
      continue;
    }
    const items = (data as ResolveTarget[] | null) || [];
    for (const it of items) {
      stats.items_scanned++;
      const haystack = `${it.headline}\n${it.ai_summary || ""}`;
      for (const m of matchers) {
        if (m.re.test(haystack)) {
          links.push({
            item_id: it.id,
            account_id: m.id,
            link_type: "mentioned",
            // Word-boundary matches get a uniform confidence. Future PRs
            // can add fuzzy/LLM resolvers with their own confidence bands.
            confidence: 0.85,
            resolver: "heuristic",
          });
        }
      }
    }
  }

  if (links.length === 0) return stats;

  for (let i = 0; i < links.length; i += LINK_BATCH) {
    const chunk = links.slice(i, i + LINK_BATCH);
    const { error } = await supa
      .from("item_account_links")
      .upsert(chunk, { onConflict: "item_id,account_id,link_type", ignoreDuplicates: true });
    if (error) {
      console.warn(`[account-resolver] link insert chunk ${i}: ${error.message}`);
      stats.errors++;
      continue;
    }
    stats.links_inserted += chunk.length;
  }

  return stats;
}
