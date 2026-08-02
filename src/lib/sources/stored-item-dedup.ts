import { getServiceClient } from "@/lib/supabase";

export const PRE_ADMISSION_DEDUP_BATCH = 20;

export interface StoredExternalIdResult {
  existingIds: Set<string>;
  errors: string[];
  checked: number;
}

/**
 * Read the exact external IDs that already exist in the items table.
 *
 * This intentionally uses the same field and 20-ID PostgREST-safe chunks as
 * the Reasoner's existing post-admission guard. Chunks run concurrently to
 * keep the broader pre-admission lookup from adding sequential round trips.
 */
export async function findStoredExternalIds(
  externalIds: readonly string[],
): Promise<StoredExternalIdResult> {
  const uniqueIds = Array.from(new Set(externalIds));
  if (uniqueIds.length === 0) {
    return { existingIds: new Set(), errors: [], checked: 0 };
  }

  const supa = getServiceClient();
  const chunks: string[][] = [];
  for (let offset = 0; offset < uniqueIds.length; offset += PRE_ADMISSION_DEDUP_BATCH) {
    chunks.push(uniqueIds.slice(offset, offset + PRE_ADMISSION_DEDUP_BATCH));
  }

  const results = await Promise.all(chunks.map(async (chunk, index) => {
    try {
      const { data, error } = await supa
        .from("items")
        .select("external_id")
        .in("external_id", chunk);
      if (error) {
        return { rows: [] as { external_id: string }[], error: `chunk ${index}: ${error.message}` };
      }
      return {
        rows: ((data as { external_id: string }[] | null) || []),
        error: null,
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return { rows: [] as { external_id: string }[], error: `chunk ${index}: ${message}` };
    }
  }));

  const existingIds = new Set<string>();
  const errors: string[] = [];
  for (const result of results) {
    for (const row of result.rows) existingIds.add(row.external_id);
    if (result.error) errors.push(result.error.slice(0, 300));
  }

  return { existingIds, errors, checked: uniqueIds.length };
}
