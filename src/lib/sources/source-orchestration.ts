import type { RawItem } from "@/types";
import {
  findStoredExternalIds,
  type StoredExternalIdResult,
} from "./stored-item-dedup";

export type SourcePriorityTier = 1 | 2 | 3;

export interface SourceAgent {
  name: string;
  fetch: () => Promise<RawItem[]>;
  cap: number;
  priority: SourcePriorityTier;
  filter?: (item: RawItem) => boolean;
  selectForAdmission?: (items: RawItem[], cap: number) => RawItem[];
  enabled?: () => boolean;
  disabledReason?: string;
}

export interface SourceRunCount {
  fetched: number;
  survived_dedup: number;
  already_stored: number;
  admitted: number;
  dropped_by_filter: number;
  dropped_by_cap: number;
  cap: number;
  priority_tier: SourcePriorityTier;
  status: "ok" | "failed" | "disabled";
  error?: string;
  disabled_reason?: string;
}

export interface FetchAllSourcesResult {
  items: RawItem[];
  source_counts: Record<string, SourceRunCount>;
  pre_admission_dedup_errors: string[];
}

export type StoredExternalIdLookup = (
  externalIds: readonly string[],
) => Promise<StoredExternalIdResult>;

/**
 * Prefer newer unseen candidates only when a source has more usable items than
 * its cap. The returned items are restored to their original source order so
 * freshness affects cap selection, not downstream ordering.
 */
export function selectUnseenItemsWithinCap(items: RawItem[], cap: number): RawItem[] {
  if (items.length <= cap) return items.slice();

  const selectedIndexes = new Set(
    items
      .map((item, index) => ({
        index,
        publishedAt: Number.isFinite(Date.parse(item.published_at))
          ? Date.parse(item.published_at)
          : Number.NEGATIVE_INFINITY,
      }))
      .sort((left, right) => right.publishedAt - left.publishedAt || left.index - right.index)
      .slice(0, cap)
      .map(({ index }) => index)
  );

  return items.filter((_item, index) => selectedIndexes.has(index));
}

export async function runSourceAgents(
  agents: SourceAgent[],
  lookupStoredExternalIds: StoredExternalIdLookup = findStoredExternalIds,
): Promise<FetchAllSourcesResult> {
  const enabled = agents.map((agent) => agent.enabled?.() ?? true);
  const settled = await Promise.allSettled(
    agents.map((agent, index) => enabled[index] ? agent.fetch() : Promise.resolve([]))
  );
  const source_counts: Record<string, SourceRunCount> = {};
  const admittedByName = new Map<string, RawItem[]>();

  const filteredByIndex = settled.map((result, index) => {
    if (!enabled[index] || result.status !== "fulfilled") return [];
    const filter = agents[index].filter;
    return filter ? result.value.filter(filter) : result.value;
  });
  const fetchedExternalIds = filteredByIndex.flatMap((items) =>
    items.map((item) => item.external_id)
  );
  const preAdmissionDedup = await lookupStoredExternalIds(fetchedExternalIds);
  for (const error of preAdmissionDedup.errors) {
    console.warn(`[sources] pre-admission dedup ${error}`);
  }

  settled.forEach((result, index) => {
    const agent = agents[index];
    if (!enabled[index]) {
      admittedByName.set(agent.name, []);
      source_counts[agent.name] = {
        fetched: 0,
        survived_dedup: 0,
        already_stored: 0,
        admitted: 0,
        dropped_by_filter: 0,
        dropped_by_cap: 0,
        cap: agent.cap,
        priority_tier: agent.priority,
        status: "disabled",
        disabled_reason: agent.disabledReason || "disabled by configuration",
      };
      console.log(`[sources] ${agent.name}: disabled`);
    } else if (result.status === "fulfilled") {
      const filtered = filteredByIndex[index];
      const unseen = filtered.filter(
        (item) => !preAdmissionDedup.existingIds.has(item.external_id)
      );
      const admitted = (agent.selectForAdmission ?? selectUnseenItemsWithinCap)(unseen, agent.cap)
        .map((item) => ({ ...item, priority_tier: agent.priority }));
      admittedByName.set(agent.name, admitted);
      source_counts[agent.name] = {
        fetched: result.value.length,
        survived_dedup: unseen.length,
        already_stored: filtered.length - unseen.length,
        admitted: admitted.length,
        dropped_by_filter: result.value.length - filtered.length,
        dropped_by_cap: Math.max(0, unseen.length - admitted.length),
        cap: agent.cap,
        priority_tier: agent.priority,
        status: "ok",
      };
      console.log(
        `[sources] ${agent.name}: fetched=${result.value.length} unseen=${unseen.length} ` +
          `admitted=${admitted.length} ` +
          `dropped_filter=${result.value.length - filtered.length} ` +
          `cap=${agent.cap} priority=${agent.priority}`
      );
    } else {
      const error = result.reason instanceof Error ? result.reason.message : String(result.reason);
      admittedByName.set(agent.name, []);
      source_counts[agent.name] = {
        fetched: 0,
        survived_dedup: 0,
        already_stored: 0,
        admitted: 0,
        dropped_by_filter: 0,
        dropped_by_cap: 0,
        cap: agent.cap,
        priority_tier: agent.priority,
        status: "failed",
        error: error.slice(0, 300),
      };
      console.warn(`[sources] ${agent.name} failed:`, error);
    }
  });

  const items: RawItem[] = [];
  for (const priority of [1, 2, 3] as const) {
    const tier = agents.filter((agent) => agent.priority === priority);
    const maxRows = Math.max(0, ...tier.map((agent) => admittedByName.get(agent.name)?.length ?? 0));
    for (let row = 0; row < maxRows; row += 1) {
      for (const agent of tier) {
        const item = admittedByName.get(agent.name)?.[row];
        if (item) items.push(item);
      }
    }
  }

  return { items, source_counts, pre_admission_dedup_errors: preAdmissionDedup.errors };
}
