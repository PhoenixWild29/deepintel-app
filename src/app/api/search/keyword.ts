import type { Item } from "@/types";

export function escapeIlikeTerm(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export function buildKeywordPattern(query: string): string {
  return `%${escapeIlikeTerm(query)}%`;
}

export function mergeKeywordItems(groups: Item[][]): Item[] {
  const byId = new Map<string, Item>();
  for (const group of groups) {
    for (const item of group) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}
