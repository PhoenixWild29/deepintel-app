// Owner recommender. For each item that has at least one linked
// account, pick the persona who is most likely to own it. Pure
// heuristic over data DeepIntel already has — watchlist match, source
// category weight, severity. No HubSpot, no LLM.
//
// Tie-breaker: deterministic persona order so the UI doesn't flicker
// between cron runs when two personas score equally.

import { getServiceClient } from "./supabase";
import type { PersonaId, SourceCategory } from "@/types";
import { PERSONA_IDS } from "@/lib/personas";

type ServiceClient = ReturnType<typeof getServiceClient>;

const PERSONA_ORDER: readonly PersonaId[] = PERSONA_IDS;

interface ProfileRow {
  user_id: PersonaId;
  watchlist: string[] | null;
  source_weights: Record<string, number> | null;
}

interface ItemRow {
  id: string;
  headline: string;
  ai_summary: string | null;
  source_category: SourceCategory;
  severity: string;
  persona_relevance: PersonaId[] | null;
}

interface AccountLinkRow {
  item_id: string;
  account_id: string;
  // Supabase typegen models foreign-table joins as arrays even when the
  // FK is many-to-one. We just want the canonical_name string.
  accounts: { canonical_name: string }[] | { canonical_name: string } | null;
}

interface OverrideRow {
  account_id: string;
  corrected_user_id: PersonaId;
  votes_count: number;
}

export interface RecommendStats {
  items_scanned: number;
  recommendations_written: number;
  skipped_no_links: number;
  errors: number;
}

const SEVERITY_BONUS: Record<string, number> = {
  critical: 0.3,
  high: 0.2,
  medium: 0.1,
  low: 0.0,
};

/**
 * Score how well a persona fits an item.
 * - Watchlist hit on headline/summary OR linked account name = +1.0 (high)
 * - persona_relevance already includes them = +0.6 (medium)
 * - profile.source_weights[item.source_category] (0..1) scaled to 0..0.5
 * - severity bonus 0..0.3
 */
function scorePersona(
  profile: ProfileRow,
  item: ItemRow,
  linkedAccountNames: string[]
): { score: number; reason: string } {
  let score = 0;
  const reasons: string[] = [];

  const haystack = `${item.headline} ${item.ai_summary || ""} ${linkedAccountNames.join(" ")}`.toLowerCase();
  const watchlist = (profile.watchlist || []).map((w) => w.toLowerCase()).filter(Boolean);
  const watchHit = watchlist.find((w) => haystack.includes(w));
  if (watchHit) {
    score += 1.0;
    reasons.push(`watchlist match: "${watchHit}"`);
  }

  if ((item.persona_relevance || []).includes(profile.user_id)) {
    score += 0.6;
    reasons.push("persona_relevance match");
  }

  const weights = profile.source_weights || {};
  const w = typeof weights[item.source_category] === "number" ? weights[item.source_category] : 0;
  if (w > 0) {
    score += w * 0.5;
    reasons.push(`source weight ${w.toFixed(2)} for ${item.source_category}`);
  }

  const sevBonus = SEVERITY_BONUS[item.severity] ?? 0;
  if (sevBonus > 0) {
    score += sevBonus;
    reasons.push(`severity ${item.severity}`);
  }

  return { score, reason: reasons.join("; ") || "default" };
}

export async function recommendOwnersForItems(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<RecommendStats> {
  const stats: RecommendStats = {
    items_scanned: 0,
    recommendations_written: 0,
    skipped_no_links: 0,
    errors: 0,
  };
  if (itemIds.length === 0) return stats;

  const { data: profiles, error: profileErr } = await supa
    .from("profiles")
    .select("user_id, watchlist, source_weights");
  if (profileErr) {
    console.warn("[owner-recommender] profiles fetch error:", profileErr.message);
    return { ...stats, errors: 1 };
  }
  const profileRows = (profiles as ProfileRow[] | null) || [];
  // Sort profiles by deterministic persona order so equal-score ties
  // resolve the same way every cron run.
  profileRows.sort(
    (a, b) => PERSONA_ORDER.indexOf(a.user_id) - PERSONA_ORDER.indexOf(b.user_id)
  );

  const ITEM_BATCH = 50;
  const recs: {
    item_id: string;
    recommended_user_id: PersonaId | null;
    recommended_owner_source: string;
    confidence: number;
    reason: string;
    updated_at: string;
  }[] = [];

  for (let i = 0; i < itemIds.length; i += ITEM_BATCH) {
    const chunk = itemIds.slice(i, i + ITEM_BATCH);
    const { data: itemRows, error: itemErr } = await supa
      .from("items")
      .select("id, headline, ai_summary, source_category, severity, persona_relevance")
      .in("id", chunk);
    if (itemErr) {
      console.warn(`[owner-recommender] items fetch chunk ${i}: ${itemErr.message}`);
      stats.errors++;
      continue;
    }

    const { data: linkRows, error: linkErr } = await supa
      .from("item_account_links")
      .select("item_id, account_id, accounts(canonical_name)")
      .in("item_id", chunk);
    if (linkErr) {
      console.warn(`[owner-recommender] links fetch chunk ${i}: ${linkErr.message}`);
      stats.errors++;
      continue;
    }
    const linksByItem = new Map<string, string[]>();
    const accountIdsByItem = new Map<string, string[]>();
    const allAccountIds = new Set<string>();
    for (const row of (linkRows as AccountLinkRow[] | null) || []) {
      const accountsField = row.accounts;
      const name = Array.isArray(accountsField)
        ? accountsField[0]?.canonical_name
        : accountsField?.canonical_name;
      if (!name) continue;
      const nameList = linksByItem.get(row.item_id) || [];
      nameList.push(name);
      linksByItem.set(row.item_id, nameList);
      const idList = accountIdsByItem.get(row.item_id) || [];
      idList.push(row.account_id);
      accountIdsByItem.set(row.item_id, idList);
      allAccountIds.add(row.account_id);
    }

    // PR-7: pull overrides for every account these items reference.
    // Overrides take precedence over the heuristic. Tiebreak across
    // multiple linked accounts: highest votes_count, then deterministic
    // persona order.
    const overridesByAccount = new Map<string, OverrideRow[]>();
    if (allAccountIds.size > 0) {
      const { data: overrideRows, error: overrideErr } = await supa
        .from("owner_overrides")
        .select("account_id, corrected_user_id, votes_count")
        .in("account_id", Array.from(allAccountIds));
      if (overrideErr) {
        console.warn(`[owner-recommender] overrides fetch chunk ${i}: ${overrideErr.message}`);
      } else {
        for (const row of (overrideRows as OverrideRow[] | null) || []) {
          const list = overridesByAccount.get(row.account_id) || [];
          list.push(row);
          overridesByAccount.set(row.account_id, list);
        }
      }
    }

    const items = (itemRows as ItemRow[] | null) || [];
    for (const it of items) {
      stats.items_scanned++;
      const linkedNames = linksByItem.get(it.id) || [];
      if (linkedNames.length === 0) {
        stats.skipped_no_links++;
        continue;
      }

      // PR-7 override-first routing.
      const itemAccountIds = accountIdsByItem.get(it.id) || [];
      const overrideCandidates: OverrideRow[] = [];
      for (const accId of itemAccountIds) {
        const list = overridesByAccount.get(accId) || [];
        for (const o of list) overrideCandidates.push(o);
      }
      if (overrideCandidates.length > 0) {
        // Sort by votes_count desc, then deterministic persona order.
        overrideCandidates.sort((a, b) => {
          if (b.votes_count !== a.votes_count) return b.votes_count - a.votes_count;
          return PERSONA_ORDER.indexOf(a.corrected_user_id) - PERSONA_ORDER.indexOf(b.corrected_user_id);
        });
        const winner = overrideCandidates[0];
        recs.push({
          item_id: it.id,
          recommended_user_id: winner.corrected_user_id,
          recommended_owner_source: "override",
          confidence: 1.0,
          reason: `user-corrected (${winner.votes_count} vote${winner.votes_count === 1 ? "" : "s"})`,
          updated_at: new Date().toISOString(),
        });
        continue;
      }

      let best: { user_id: PersonaId; score: number; reason: string } | null = null;
      for (const profile of profileRows) {
        const { score, reason } = scorePersona(profile, it, linkedNames);
        if (best === null || score > best.score) {
          best = { user_id: profile.user_id, score, reason };
        }
      }

      if (!best || best.score === 0) {
        stats.skipped_no_links++;
        continue;
      }

      // Confidence band: clamp score to 0..1 with a soft cap. Watchlist
      // hits push close to 1.0; everything else stays in 0.4..0.8.
      const confidence = Math.max(0, Math.min(1, best.score / 2));

      recs.push({
        item_id: it.id,
        recommended_user_id: best.user_id,
        recommended_owner_source: "heuristic",
        confidence: Number(confidence.toFixed(2)),
        reason: best.reason,
        updated_at: new Date().toISOString(),
      });
    }
  }

  if (recs.length === 0) return stats;

  const REC_BATCH = 50;
  for (let i = 0; i < recs.length; i += REC_BATCH) {
    const chunk = recs.slice(i, i + REC_BATCH);
    const { error } = await supa
      .from("item_owner_recommendations")
      .upsert(chunk, { onConflict: "item_id" });
    if (error) {
      console.warn(`[owner-recommender] upsert chunk ${i}: ${error.message}`);
      stats.errors++;
      continue;
    }
    stats.recommendations_written += chunk.length;
  }

  return stats;
}
