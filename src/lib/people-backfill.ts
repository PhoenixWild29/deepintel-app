// Order 6 P6-6 people / relationship historical backfill.
//
// This wrapper is deliberately queue-only. It scans bounded windows of
// historical data, finds source-backed items already linked to accounts, and
// hands those item IDs to the existing relationship resolver. The resolver owns
// relationship_review_queue writes and never canonicalizes people or edges.

import { randomUUID } from "node:crypto";
import { getServiceClient } from "./supabase";
import {
  resolveRelationshipCandidates,
  type RelationshipResolverStats,
} from "./relationship-resolver";

type ServiceClient = ReturnType<typeof getServiceClient>;

const DEFAULT_BATCH_SIZE = 25;
const MAX_BATCH_SIZE = 200;
const DEFAULT_MAX_PAGES = 5;
const MAX_SCAN_PAGES = 25;
const SCAN_PAGE_SIZE = 200;
const DEFAULT_RECENT_DAYS = 365;
const MAX_RECENT_DAYS = 3650;

interface AccountPersonScanRow {
  id: string;
  account_id: string;
  primary_source_url: string | null;
  primary_source_label: string | null;
  primary_source_accessed_at: string | null;
  seniority: string | null;
  resolution_status: string | null;
}

interface ItemScanRow {
  id: string;
  published_at: string | null;
}

interface ItemAccountLinkRow {
  item_id: string;
  account_id: string;
}

export interface PeopleBackfillOptions {
  batchSize?: number;
  maxPages?: number;
  recentDays?: number;
}

export interface PeopleBackfillStats {
  correlation_id: string;
  inner_resolver_correlation_id: string | null;
  batch_size: number;
  max_pages: number;
  recent_days: number;
  pages_scanned: number;
  scan_exhausted: boolean;
  account_people_scanned: number;
  account_people_missing_order6_metadata: number;
  account_people_missing_source_context: number;
  item_links_scanned: number;
  item_candidates: number;
  item_candidates_from_people_accounts: number;
  skipped_existing_source_item: number;
  skipped_unlinked_item: number;
  scanned: number;
  queued: number;
  skipped: number;
  errors: number;
  resolver: Omit<RelationshipResolverStats, "correlation_id"> | null;
  duration_ms: number;
}

function clampInt(
  value: number | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value as number)));
}

function lacksOrder6Metadata(person: AccountPersonScanRow): boolean {
  return (
    !person.primary_source_url ||
    !person.primary_source_label ||
    !person.primary_source_accessed_at ||
    !person.seniority ||
    person.resolution_status === "manual_imported"
  );
}

async function fetchSeenSourceItemIds(supa: ServiceClient): Promise<Set<string>> {
  const { data, error } = await supa
    .from("relationship_review_queue")
    .select("source_item_id")
    .not("source_item_id", "is", null);
  if (error) {
    throw new Error(`backfillPeopleBatch seen lookup: ${error.message}`);
  }
  return new Set(
    ((data as { source_item_id: string | null }[] | null) ?? [])
      .map((row) => row.source_item_id)
      .filter((id): id is string => id !== null)
  );
}

async function scanAccountPeople(
  supa: ServiceClient,
  maxPages: number
): Promise<{
  pagesScanned: number;
  scanExhausted: boolean;
  accountIdsWithMetadataGaps: Set<string>;
  scanned: number;
  missingMetadata: number;
  missingSourceContext: number;
}> {
  const accountIdsWithMetadataGaps = new Set<string>();
  let pagesScanned = 0;
  let scanExhausted = false;
  let scanned = 0;
  let missingMetadata = 0;
  let missingSourceContext = 0;

  for (let page = 0; page < maxPages; page++) {
    const from = page * SCAN_PAGE_SIZE;
    const to = from + SCAN_PAGE_SIZE - 1;
    const { data, error } = await supa
      .from("account_people")
      .select(
        "id, account_id, primary_source_url, primary_source_label, primary_source_accessed_at, seniority, resolution_status"
      )
      .eq("profile_status", "canonical")
      .eq("is_deleted", false)
      .order("updated_at", { ascending: true })
      .range(from, to);
    if (error) throw new Error(`backfillPeopleBatch account_people fetch: ${error.message}`);

    const rows = (data as AccountPersonScanRow[] | null) ?? [];
    pagesScanned++;
    scanned += rows.length;
    for (const row of rows) {
      if (!lacksOrder6Metadata(row)) continue;
      missingMetadata++;
      accountIdsWithMetadataGaps.add(row.account_id);
      if (!row.primary_source_url || !row.primary_source_accessed_at) {
        missingSourceContext++;
      }
    }
    if (rows.length < SCAN_PAGE_SIZE) {
      scanExhausted = true;
      break;
    }
  }

  return {
    pagesScanned,
    scanExhausted,
    accountIdsWithMetadataGaps,
    scanned,
    missingMetadata,
    missingSourceContext,
  };
}

async function collectRecentLinkedItemIds(args: {
  supa: ServiceClient;
  sinceIso: string;
  batchSize: number;
  maxPages: number;
  seenSourceItemIds: Set<string>;
  accountIdsWithMetadataGaps: Set<string>;
}): Promise<{
  itemIds: string[];
  pagesScanned: number;
  scanExhausted: boolean;
  itemLinksScanned: number;
  skippedExistingSourceItem: number;
  skippedUnlinkedItem: number;
  fromPeopleAccounts: number;
}> {
  const itemIds: string[] = [];
  const selected = new Set<string>();
  let pagesScanned = 0;
  let scanExhausted = false;
  let itemLinksScanned = 0;
  let skippedExistingSourceItem = 0;
  let skippedUnlinkedItem = 0;
  let fromPeopleAccounts = 0;

  for (let page = 0; page < args.maxPages && itemIds.length < args.batchSize; page++) {
    const from = page * SCAN_PAGE_SIZE;
    const to = from + SCAN_PAGE_SIZE - 1;
    const { data, error } = await args.supa
      .from("items")
      .select("id, published_at")
      .gte("published_at", args.sinceIso)
      .order("published_at", { ascending: false })
      .range(from, to);
    if (error) throw new Error(`backfillPeopleBatch items fetch: ${error.message}`);

    const rows = (data as ItemScanRow[] | null) ?? [];
    pagesScanned++;
    if (rows.length === 0) {
      scanExhausted = true;
      break;
    }

    const pageIds = rows.map((row) => row.id);
    const { data: linkData, error: linkError } = await args.supa
      .from("item_account_links")
      .select("item_id, account_id")
      .in("item_id", pageIds);
    if (linkError) {
      throw new Error(`backfillPeopleBatch item_account_links fetch: ${linkError.message}`);
    }

    const links = (linkData as ItemAccountLinkRow[] | null) ?? [];
    itemLinksScanned += links.length;
    const linkedAccountsByItem = new Map<string, string[]>();
    for (const link of links) {
      const current = linkedAccountsByItem.get(link.item_id) ?? [];
      current.push(link.account_id);
      linkedAccountsByItem.set(link.item_id, current);
    }

    for (const row of rows) {
      const linkedAccounts = linkedAccountsByItem.get(row.id) ?? [];
      if (linkedAccounts.length === 0) {
        skippedUnlinkedItem++;
        continue;
      }
      if (args.seenSourceItemIds.has(row.id)) {
        skippedExistingSourceItem++;
        continue;
      }
      if (selected.has(row.id)) continue;
      selected.add(row.id);
      itemIds.push(row.id);
      if (linkedAccounts.some((accountId) => args.accountIdsWithMetadataGaps.has(accountId))) {
        fromPeopleAccounts++;
      }
      if (itemIds.length >= args.batchSize) break;
    }

    if (rows.length < SCAN_PAGE_SIZE) {
      scanExhausted = true;
      break;
    }
  }

  return {
    itemIds,
    pagesScanned,
    scanExhausted,
    itemLinksScanned,
    skippedExistingSourceItem,
    skippedUnlinkedItem,
    fromPeopleAccounts,
  };
}

export async function backfillPeopleBatch(
  options: PeopleBackfillOptions = {},
  supa: ServiceClient = getServiceClient()
): Promise<PeopleBackfillStats> {
  const t0 = Date.now();
  const correlationId = randomUUID();
  const batchSize = clampInt(options.batchSize, DEFAULT_BATCH_SIZE, 1, MAX_BATCH_SIZE);
  const maxPages = clampInt(options.maxPages, DEFAULT_MAX_PAGES, 1, MAX_SCAN_PAGES);
  const recentDays = clampInt(options.recentDays, DEFAULT_RECENT_DAYS, 1, MAX_RECENT_DAYS);
  const sinceIso = new Date(Date.now() - recentDays * 86400 * 1000).toISOString();

  const seenSourceItemIds = await fetchSeenSourceItemIds(supa);
  const peopleScan = await scanAccountPeople(supa, maxPages);
  const itemScan = await collectRecentLinkedItemIds({
    supa,
    sinceIso,
    batchSize,
    maxPages,
    seenSourceItemIds,
    accountIdsWithMetadataGaps: peopleScan.accountIdsWithMetadataGaps,
  });

  const baseSkipped =
    itemScan.skippedExistingSourceItem +
    itemScan.skippedUnlinkedItem +
    peopleScan.missingSourceContext;
  let resolverStats: RelationshipResolverStats | null = null;
  if (itemScan.itemIds.length > 0) {
    resolverStats = await resolveRelationshipCandidates(itemScan.itemIds, supa);
  }

  const skippedFromResolver = resolverStats
    ? resolverStats.skipped_personless +
      resolverStats.skipped_seniority +
      resolverStats.skipped_existing_queue +
      resolverStats.audit_only_matches
    : 0;

  const stats: PeopleBackfillStats = {
    correlation_id: correlationId,
    inner_resolver_correlation_id: resolverStats?.correlation_id ?? null,
    batch_size: batchSize,
    max_pages: maxPages,
    recent_days: recentDays,
    pages_scanned: Math.max(peopleScan.pagesScanned, itemScan.pagesScanned),
    scan_exhausted: peopleScan.scanExhausted && itemScan.scanExhausted,
    account_people_scanned: peopleScan.scanned,
    account_people_missing_order6_metadata: peopleScan.missingMetadata,
    account_people_missing_source_context: peopleScan.missingSourceContext,
    item_links_scanned: itemScan.itemLinksScanned,
    item_candidates: itemScan.itemIds.length,
    item_candidates_from_people_accounts: itemScan.fromPeopleAccounts,
    skipped_existing_source_item: itemScan.skippedExistingSourceItem,
    skipped_unlinked_item: itemScan.skippedUnlinkedItem,
    scanned: peopleScan.scanned + itemScan.itemIds.length,
    queued: resolverStats?.queued_pending ?? 0,
    skipped: baseSkipped + skippedFromResolver,
    errors: resolverStats?.errors ?? 0,
    resolver: resolverStats
      ? {
          scanned: resolverStats.scanned,
          skipped_personless: resolverStats.skipped_personless,
          skipped_seniority: resolverStats.skipped_seniority,
          skipped_existing_queue: resolverStats.skipped_existing_queue,
          audit_only_matches: resolverStats.audit_only_matches,
          queued_pending: resolverStats.queued_pending,
          llm_invoked: resolverStats.llm_invoked,
          llm_failures: resolverStats.llm_failures,
          errors: resolverStats.errors,
          confidence_band_histogram: resolverStats.confidence_band_histogram,
        }
      : null,
    duration_ms: Date.now() - t0,
  };

  await writePeopleBackfillAuditLog(supa, stats, itemScan.itemIds);
  return stats;
}

async function writePeopleBackfillAuditLog(
  supa: ServiceClient,
  stats: PeopleBackfillStats,
  itemIdsProcessed: string[]
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "people_backfill",
      tool: "backfill_people_batch",
      args: {
        correlation_id: stats.correlation_id,
        inner_resolver_correlation_id: stats.inner_resolver_correlation_id,
        stats,
        item_ids_processed: itemIdsProcessed,
      },
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[people_backfill] correlation_id=${stats.correlation_id} audit_log insert error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[people_backfill] correlation_id=${stats.correlation_id} audit_log insert threw:`,
      msg.slice(0, 240)
    );
  }
}
