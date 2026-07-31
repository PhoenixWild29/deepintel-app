import type { RawItem } from "@/types";

export type SourcePriorityTier = 1 | 2 | 3;

export interface SourceAgent {
  name: string;
  fetch: () => Promise<RawItem[]>;
  cap: number;
  priority: SourcePriorityTier;
  filter?: (item: RawItem) => boolean;
  enabled?: () => boolean;
  disabledReason?: string;
}

export interface SourceRunCount {
  fetched: number;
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
}

export async function runSourceAgents(agents: SourceAgent[]): Promise<FetchAllSourcesResult> {
  const enabled = agents.map((agent) => agent.enabled?.() ?? true);
  const settled = await Promise.allSettled(
    agents.map((agent, index) => enabled[index] ? agent.fetch() : Promise.resolve([]))
  );
  const source_counts: Record<string, SourceRunCount> = {};
  const admittedByName = new Map<string, RawItem[]>();

  settled.forEach((result, index) => {
    const agent = agents[index];
    if (!enabled[index]) {
      admittedByName.set(agent.name, []);
      source_counts[agent.name] = {
        fetched: 0,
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
      const filtered = agent.filter ? result.value.filter(agent.filter) : result.value;
      const admitted = filtered
        .slice(0, agent.cap)
        .map((item) => ({ ...item, priority_tier: agent.priority }));
      admittedByName.set(agent.name, admitted);
      source_counts[agent.name] = {
        fetched: result.value.length,
        admitted: admitted.length,
        dropped_by_filter: result.value.length - filtered.length,
        dropped_by_cap: Math.max(0, filtered.length - admitted.length),
        cap: agent.cap,
        priority_tier: agent.priority,
        status: "ok",
      };
      console.log(
        `[sources] ${agent.name}: fetched=${result.value.length} admitted=${admitted.length} ` +
          `dropped_filter=${result.value.length - filtered.length} ` +
          `cap=${agent.cap} priority=${agent.priority}`
      );
    } else {
      const error = result.reason instanceof Error ? result.reason.message : String(result.reason);
      admittedByName.set(agent.name, []);
      source_counts[agent.name] = {
        fetched: 0,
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

  return { items, source_counts };
}
