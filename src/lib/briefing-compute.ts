// Shared per-persona briefing computation.
// Used by both the cron (writes the result + the morning brief into the
// briefings table) and /api/briefing (falls back to live computation when
// no stored briefing exists for today's UTC date yet).

import { SEVERITY_RANK, type Item, type PersonaId, type SourceCategory } from "@/types";
import { getServiceClient } from "./supabase";

export interface ComputedBriefing {
  top_three: Item[];
  sections: Record<string, Item[]>;
  worth_a_scan: Item[];
  // Flat priority-ordered list (top_three then section items in the same
  // weighted order). Morning-brief generator consumes this — it wants the
  // top N items in priority order, regardless of section breakdown.
  ordered_items: Item[];
}

export interface BriefingProfile {
  user_id: string;
  name: string;
  role: string;
  source_weights: Record<string, number>;
}

/** UTC date as YYYY-MM-DD — the unique key on briefings(user_id, date). */
export function utcDateString(d: Date = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export async function computeBriefingForPersona(
  personaId: PersonaId
): Promise<{ profile: BriefingProfile; computed: ComputedBriefing } | null> {
  const supa = getServiceClient();

  const { data: profileRow } = await supa
    .from("profiles")
    .select("user_id, name, role, source_weights")
    .eq("user_id", personaId)
    .single();
  if (!profileRow) return null;
  const profile = profileRow as BriefingProfile;

  const since = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  const { data: items, error } = await supa
    .from("items")
    .select("*")
    .gte("published_at", since)
    .contains("persona_relevance", [personaId])
    .order("published_at", { ascending: false })
    .limit(80);
  if (error) throw new Error(error.message);

  type Scored = Item & { _score: number };
  const list: Item[] = (items as Item[] | null) || [];
  const sourceWeights = profile.source_weights || {};

  const weighted: Scored[] = list.map((it) => {
    const w = sourceWeights[it.source_category] ?? 0.5;
    const sevScore = 4 - (SEVERITY_RANK[it.severity] ?? 3);
    return { ...it, _score: sevScore * w };
  });
  weighted.sort((a, b) => b._score - a._score);

  const top_three = weighted.slice(0, 3);
  const top3Ids = new Set(top_three.map((i) => i.id));
  const sections: Record<string, Item[]> = {};
  for (const i of weighted) {
    if (top3Ids.has(i.id)) continue;
    const key = i.source_category as SourceCategory;
    if (!sections[key]) sections[key] = [];
    sections[key].push(i);
  }

  let worth_a_scan: Item[] = [];
  if (weighted.length === 0) {
    const { data: fallbackItems, error: fallbackError } = await supa
      .from("items")
      .select("*")
      .gte("published_at", since)
      .order("published_at", { ascending: false })
      .limit(80);
    if (fallbackError) throw new Error(fallbackError.message);

    const selectedIds = new Set([
      ...top_three.map((item) => item.id),
      ...Object.values(sections).flatMap((items) => items.map((item) => item.id)),
    ]);
    worth_a_scan = ((fallbackItems as Item[] | null) || []).map((it) => {
      const w = sourceWeights[it.source_category] ?? 0.5;
      const sevScore = 4 - (SEVERITY_RANK[it.severity] ?? 3);
      return { item: it, _score: sevScore * w };
    })
      .sort((a, b) => b._score - a._score)
      .filter(({ item }) => !selectedIds.has(item.id))
      .slice(0, 5)
      .map(({ item }) => item);
  }

  return {
    profile,
    computed: {
      top_three,
      sections,
      worth_a_scan,
      ordered_items: weighted,
    },
  };
}
