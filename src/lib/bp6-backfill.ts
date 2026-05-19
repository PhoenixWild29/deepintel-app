// BP-6 historical backfill — Order 5 final sub-PR.
//
// Per Spec_Order_5 §4 "Migration and backfill notes":
//
//   - Backfill writes to a review queue, not to canonical tables.
//     Every resolver decision lands in resolver_review_queue. An admin
//     batch-approves or rejects. Only approved decisions promote.
//
//   - Existing Deals are not migrated automatically. Each Deal gets a
//     candidate Sponsorship link in the review queue. Admin approval
//     moves the link to canonical.
//
//   - No silent data overwrites. The migration must not touch existing
//     items, deals, ai_summary, severity, tags, or any Reasoner-owned
//     field. Entity links are additive only.
//
//   - Staged rollout: turn on the resolver for new items first
//     (forward-only mode), validate quality for a week, then run the
//     backfill on historical items with the review queue.
//
// This module is the read side of the backfill — two helpers, one per
// source surface:
//
//   - backfillItemsBatch: walks historical items whose source_category
//     is sponsorship-relevant and that the resolver hasn't seen yet,
//     hands the IDs to the existing resolveSponsorshipEntities() from
//     BP-2. That function already enforces "queue row, not canonical
//     write" so this wrapper is mostly a paginator + idempotency
//     filter on top of it.
//
//   - backfillDealsBatch: walks deals that have no row in
//     resolver_review_queue and no row in sponsorships referencing
//     them, derives a candidate Brand from deal.account_id → brand
//     (where brands.account_id matches), heuristic-matches a candidate
//     Property against deal_name, and writes one
//     candidate_deal_id-bearing row to resolver_review_queue per deal.
//     No LLM in this path — the brand candidate is deterministic and
//     the property candidate is heuristic-only; admin curation
//     promotes or rejects.
//
// Both batches are bounded per invocation so the route can return well
// under the Vercel ~60s response-start window. Admin loops the
// endpoint until both scanned===0 (items) / queued===0 (deals) AND
// scan_exhausted===true on a single response — that's the contract
// for "backlog truly drained within the bounded scan progression."
// Each invocation writes a single audit_log row carrying the batch's
// correlation_id, counts, and the list of touched IDs (items-side
// also writes a second audit_log row from the inner resolver, joined
// via inner_resolver_correlation_id).

import { randomUUID } from "node:crypto";
import { getServiceClient } from "./supabase";
import { resolveSponsorshipEntities, type ResolverStats } from "./sponsorship-resolver";
import type { SourceCategory } from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

// Per-invocation caps. Admin drives the loop; a generous default keeps
// progress visible per call without crossing the response-start
// threshold under typical resolver latency (~2s/item LLM, ~0s/item
// heuristic-only).
const DEFAULT_ITEM_BATCH = 10;
const MAX_ITEM_BATCH = 25;
const DEFAULT_DEAL_BATCH = 25;
const MAX_DEAL_BATCH = 100;

// Round-2 blocker #3: paginated scan bounds. The previous version
// fetched the first `cap * 5` records and stopped — if the early
// chronological window was entirely already-processed, the endpoint
// returned scanned=0 even though unprocessed rows existed later. The
// scan now walks the table in pages until it either accumulates `cap`
// eligible records or hits MAX_SCAN_PAGES * SCAN_PAGE_SIZE rows
// examined. "Empty result" now genuinely means "no eligible rows in
// the next MAX_SCAN_PAGES * SCAN_PAGE_SIZE candidates" — admin keeps
// looping until that bound is also exhausted.
const SCAN_PAGE_SIZE = 200;
const MAX_SCAN_PAGES = 25; // 5000 candidate rows examined per invocation

// Same set the BP-2 resolver scans. Investment + capital items are
// excluded for the same reason BP-2 excludes them — they can mention
// brand/property without being sponsorship events, and the LLM
// pre-filter floods the admin queue with non-sponsorship pending rows.
const SPONSORSHIP_CATEGORIES: ReadonlySet<SourceCategory> = new Set<SourceCategory>([
  "deals",
  "property",
  "athlete",
  "client",
]);

// Round-2 important A: distinguish the wrapper batch correlation_id
// from the resolver's own correlation_id. The wrapper writes one
// audit_log row stamped with `correlation_id` (its own batch id);
// resolveSponsorshipEntities() writes a separate audit_log row stamped
// with `inner_resolver_correlation_id`. Both IDs surface in the
// response so an operator joining the two rows has the join keys.
export interface ItemsBackfillStats extends Omit<ResolverStats, "correlation_id"> {
  fetched: number;
  batch_size: number;
  pages_scanned: number;
  scan_exhausted: boolean;
  inner_resolver_correlation_id: string | null;
  correlation_id: string;
  duration_ms: number;
}

export interface DealsBackfillStats {
  fetched: number;
  batch_size: number;
  pages_scanned: number;
  scan_exhausted: boolean;
  queued: number;
  // Round-2 important B: renamed from skipped_no_brand. These deals
  // WERE queued — they just queued with candidate_brand_id=null +
  // candidate_new_brand_name=account.canonical_name as a hint, so admin
  // can spin up a fresh Brand row at approval time. The prior name
  // implied the deal was dropped.
  queued_without_brand: number;
  skipped_existing_review: number;
  skipped_existing_sponsorship: number;
  errors: number;
  correlation_id: string;
  duration_ms: number;
}

/**
 * Pull up to batchSize historical items that:
 *   - have a sponsorship-relevant source_category
 *   - do not yet have a resolver_review_queue row
 *
 * Then hand them to resolveSponsorshipEntities() in queue-only mode
 * (allowAutoLink=false — round-2 blocker #1) so BP-6 historical
 * decisions land in resolver_review_queue as pending rows for admin
 * approval rather than auto-linking to canonical sponsorships.
 *
 * Round-2 blocker #3: pagination walks the items table in pages of
 * SCAN_PAGE_SIZE up to MAX_SCAN_PAGES until we either accumulate `cap`
 * eligible IDs or hit the scan bound. An empty result now genuinely
 * means "no eligible rows in the next MAX_SCAN_PAGES * SCAN_PAGE_SIZE
 * candidates" — not "first window happened to be all-already-seen."
 * scan_exhausted=true signals "table truly empty past this point."
 */
export async function backfillItemsBatch(
  batchSize: number = DEFAULT_ITEM_BATCH,
  supa: ServiceClient = getServiceClient()
): Promise<ItemsBackfillStats> {
  const t0 = Date.now();
  const correlationId = randomUUID();
  const cap = Math.max(1, Math.min(batchSize, MAX_ITEM_BATCH));

  // Items that already have ANY resolver_review_queue row are skipped.
  // The seen set is bounded by how big the queue grew (post-rollout
  // measured in low thousands) so an in-memory Set is fine. The index
  // on source_item_id makes the lookup query fast.
  const { data: seenRows, error: seenErr } = await supa
    .from("resolver_review_queue")
    .select("source_item_id")
    .not("source_item_id", "is", null);
  if (seenErr) {
    throw new Error(`backfillItemsBatch seen lookup: ${seenErr.message}`);
  }
  const seenIds = new Set(
    ((seenRows as { source_item_id: string | null }[] | null) ?? [])
      .map((r) => r.source_item_id)
      .filter((id): id is string => id !== null)
  );

  // Paginated scan. Walk the items table in chronological order using
  // .range() offsets and accumulate eligible IDs (sponsorship-relevant
  // category AND not yet in resolver_review_queue) until we hit `cap`
  // OR hit the scan bound. scan_exhausted=true means the table is
  // genuinely past the last candidate.
  const eligible: string[] = [];
  let fetchedTotal = 0;
  let pagesScanned = 0;
  let scanExhausted = false;
  for (let page = 0; page < MAX_SCAN_PAGES; page++) {
    const from = page * SCAN_PAGE_SIZE;
    const to = from + SCAN_PAGE_SIZE - 1;
    const { data, error } = await supa
      .from("items")
      .select("id")
      .in("source_category", Array.from(SPONSORSHIP_CATEGORIES) as string[])
      .order("published_at", { ascending: true })
      .range(from, to);
    if (error) throw new Error(`backfillItemsBatch fetch: ${error.message}`);
    const rows = (data as { id: string }[] | null) ?? [];
    pagesScanned++;
    fetchedTotal += rows.length;
    for (const r of rows) {
      if (seenIds.has(r.id)) continue;
      eligible.push(r.id);
      if (eligible.length >= cap) break;
    }
    if (eligible.length >= cap) break;
    if (rows.length < SCAN_PAGE_SIZE) {
      scanExhausted = true;
      break;
    }
  }

  if (eligible.length === 0) {
    const empty: ItemsBackfillStats = {
      scanned: 0,
      skipped_category: 0,
      skipped_existing_review: 0,
      auto_linked: 0,
      queued_pending: 0,
      llm_invoked: 0,
      not_sponsorship_event: 0,
      errors: 0,
      fetched: fetchedTotal,
      batch_size: cap,
      pages_scanned: pagesScanned,
      scan_exhausted: scanExhausted,
      inner_resolver_correlation_id: null,
      correlation_id: correlationId,
      duration_ms: Date.now() - t0,
    };
    // Empty audit row — operators care whether "0 scanned" means
    // "backlog exhausted (scan_exhausted=true)" vs "scan bound hit
    // without finding eligible rows (scan_exhausted=false)."
    await writeBackfillAuditLog(supa, "items", correlationId, empty, [], []);
    return empty;
  }

  // Round-2 blocker #1: queue-only mode. Historical items never auto-
  // link via the canonical resolver_auto_link RPC; would-be auto-links
  // become pending review rows preserving the same brand/property
  // candidates + confidences for admin approval.
  const resolverStats = await resolveSponsorshipEntities(eligible, supa, {
    allowAutoLink: false,
  });

  const out: ItemsBackfillStats = {
    scanned: resolverStats.scanned,
    skipped_category: resolverStats.skipped_category,
    skipped_existing_review: resolverStats.skipped_existing_review,
    auto_linked: resolverStats.auto_linked,
    queued_pending: resolverStats.queued_pending,
    llm_invoked: resolverStats.llm_invoked,
    not_sponsorship_event: resolverStats.not_sponsorship_event,
    errors: resolverStats.errors,
    fetched: fetchedTotal,
    batch_size: cap,
    pages_scanned: pagesScanned,
    scan_exhausted: scanExhausted,
    inner_resolver_correlation_id: resolverStats.correlation_id,
    correlation_id: correlationId,
    duration_ms: Date.now() - t0,
  };
  await writeBackfillAuditLog(supa, "items", correlationId, out, eligible, []);
  return out;
}

interface DealRow {
  id: string;
  account_id: string;
  deal_name: string;
}

interface BrandRow {
  id: string;
  account_id: string | null;
  canonical_name: string;
  aliases: string[];
}

interface PropertyRow {
  id: string;
  canonical_name: string;
  aliases: string[];
}

/**
 * Pull up to batchSize deals that:
 *   - have no resolver_review_queue row referencing them
 *   - have no sponsorships row referencing them (deal_id FK)
 *
 * For each deal, propose a candidate sponsorship in the review queue:
 *   - candidate_brand_id: brand with brands.account_id = deal.account_id
 *     (deterministic — the account_id was the original link from the
 *     RE pipeline). When no brand exists for the account, the row
 *     still gets queued with candidate_brand_id=null + a candidate_
 *     new_brand_name hint pulled from the account, so admin can spin
 *     up a brand at approval time.
 *   - candidate_property_id: heuristic word-boundary match against
 *     deal_name. No LLM in the BP-6 deal path — the property guess
 *     is heuristic-only; admin curates.
 *
 * Idempotency: re-running skips deals that already have ANY review
 * queue row OR an existing sponsorship.
 *
 * Round-2 blocker #3: paginated scan (same shape as the items path)
 * walks the deals table until either `cap` eligible deals accumulated
 * or MAX_SCAN_PAGES * SCAN_PAGE_SIZE rows examined. scan_exhausted
 * signals "no more deals past this point" so admin loops know when to
 * stop.
 */
export async function backfillDealsBatch(
  batchSize: number = DEFAULT_DEAL_BATCH,
  supa: ServiceClient = getServiceClient()
): Promise<DealsBackfillStats> {
  const t0 = Date.now();
  const correlationId = randomUUID();
  const cap = Math.max(1, Math.min(batchSize, MAX_DEAL_BATCH));

  // Deals that already have a candidate_deal_id row in the queue —
  // skip these (idempotency).
  const { data: queuedRows, error: queuedErr } = await supa
    .from("resolver_review_queue")
    .select("candidate_deal_id")
    .not("candidate_deal_id", "is", null);
  if (queuedErr) {
    throw new Error(`backfillDealsBatch queued lookup: ${queuedErr.message}`);
  }
  const queuedIds = new Set(
    ((queuedRows as { candidate_deal_id: string | null }[] | null) ?? [])
      .map((r) => r.candidate_deal_id)
      .filter((id): id is string => id !== null)
  );

  // Deals that already have a sponsorships row — also skip (canonical
  // link already exists, no candidate needed).
  const { data: linkedRows, error: linkedErr } = await supa
    .from("sponsorships")
    .select("deal_id")
    .not("deal_id", "is", null)
    .eq("is_deleted", false);
  if (linkedErr) {
    throw new Error(`backfillDealsBatch linked lookup: ${linkedErr.message}`);
  }
  const linkedIds = new Set(
    ((linkedRows as { deal_id: string | null }[] | null) ?? [])
      .map((r) => r.deal_id)
      .filter((id): id is string => id !== null)
  );

  // Paginated scan — same shape as the items path. Walk in
  // chronological order, accumulate eligible deals, stop on cap or
  // scan bound or true exhaustion.
  const eligibleDeals: DealRow[] = [];
  let fetchedTotal = 0;
  let pagesScanned = 0;
  let scanExhausted = false;
  let skippedExistingReview = 0;
  let skippedExistingSponsorship = 0;
  for (let page = 0; page < MAX_SCAN_PAGES; page++) {
    const from = page * SCAN_PAGE_SIZE;
    const to = from + SCAN_PAGE_SIZE - 1;
    const { data: dealRows, error: dealsErr } = await supa
      .from("deals")
      .select("id, account_id, deal_name")
      .order("created_at", { ascending: true })
      .range(from, to);
    if (dealsErr) throw new Error(`backfillDealsBatch deals fetch: ${dealsErr.message}`);
    const pageDeals = (dealRows as DealRow[] | null) ?? [];
    pagesScanned++;
    fetchedTotal += pageDeals.length;
    for (const d of pageDeals) {
      if (queuedIds.has(d.id)) {
        skippedExistingReview++;
        continue;
      }
      if (linkedIds.has(d.id)) {
        skippedExistingSponsorship++;
        continue;
      }
      eligibleDeals.push(d);
      if (eligibleDeals.length >= cap) break;
    }
    if (eligibleDeals.length >= cap) break;
    if (pageDeals.length < SCAN_PAGE_SIZE) {
      scanExhausted = true;
      break;
    }
  }

  const stats: DealsBackfillStats = {
    fetched: fetchedTotal,
    batch_size: cap,
    pages_scanned: pagesScanned,
    scan_exhausted: scanExhausted,
    queued: 0,
    queued_without_brand: 0,
    skipped_existing_review: skippedExistingReview,
    skipped_existing_sponsorship: skippedExistingSponsorship,
    errors: 0,
    correlation_id: correlationId,
    duration_ms: 0,
  };

  if (eligibleDeals.length === 0) {
    stats.duration_ms = Date.now() - t0;
    await writeBackfillAuditLog(supa, "deals", correlationId, stats, [], []);
    return stats;
  }

  // Resolve candidate brand for each eligible deal via account_id.
  const accountIds = Array.from(new Set(eligibleDeals.map((d) => d.account_id)));
  const { data: brandRows, error: brandErr } = await supa
    .from("brands")
    .select("id, account_id, canonical_name, aliases")
    .in("account_id", accountIds)
    .eq("is_deleted", false);
  if (brandErr) {
    throw new Error(`backfillDealsBatch brand lookup: ${brandErr.message}`);
  }
  const brandByAccount = new Map<string, BrandRow>();
  for (const b of (brandRows as BrandRow[] | null) ?? []) {
    if (b.account_id) brandByAccount.set(b.account_id, b);
  }

  // Account name fallback for the candidate_new_brand_name hint.
  const { data: accountRows, error: accountErr } = await supa
    .from("accounts")
    .select("id, canonical_name")
    .in("id", accountIds);
  if (accountErr) {
    throw new Error(`backfillDealsBatch account lookup: ${accountErr.message}`);
  }
  const accountNameById = new Map<string, string>();
  for (const a of (accountRows as { id: string; canonical_name: string }[] | null) ?? []) {
    accountNameById.set(a.id, a.canonical_name);
  }

  // Property heuristic — fetch all non-deleted properties once for the
  // batch and word-boundary match each deal_name against canonical_name
  // / aliases. Same pattern as src/lib/sponsorship-resolver.ts but
  // inlined here so the BP-6 deal path doesn't depend on a private
  // helper.
  const { data: propertyRows, error: propErr } = await supa
    .from("properties")
    .select("id, canonical_name, aliases")
    .eq("is_deleted", false);
  if (propErr) {
    throw new Error(`backfillDealsBatch property lookup: ${propErr.message}`);
  }
  const properties = (propertyRows as PropertyRow[] | null) ?? [];

  const queuedDealIds: string[] = [];
  for (const deal of eligibleDeals) {
    try {
      const brand = brandByAccount.get(deal.account_id) ?? null;
      const accountName = accountNameById.get(deal.account_id) ?? null;
      const propertyHit = matchProperty(deal.deal_name, properties);

      // Per Spec_Order_5 §3 content rules: "no fabricated brands /
      // properties in the system of record." We do NOT auto-create
      // canonical rows from a deal candidate — we write the queue row
      // with whatever IDs we resolved and let admin promote them.
      const row = {
        source_item_id: null as string | null,
        candidate_deal_id: deal.id,
        candidate_brand_id: brand?.id ?? null,
        candidate_property_id: propertyHit?.id ?? null,
        candidate_sponsorship_id: null as string | null,
        candidate_new_brand_name: brand ? null : accountName,
        candidate_new_property_name: null as string | null,
        brand_match_confidence: brand ? 1.0 : null,
        property_match_confidence: propertyHit ? propertyHit.confidence : null,
        resolver_used_llm: false,
        llm_rationale_brand: null as string | null,
        llm_rationale_property: null as string | null,
        is_sponsorship_event: true,
        review_status: "pending" as const,
        resolver_correlation_id: correlationId,
      };

      const { error: insErr } = await supa
        .from("resolver_review_queue")
        .insert(row);
      if (insErr) {
        // Unique-violation on the partial pending-per-deal index is
        // benign — another concurrent backfill won the race. Count as
        // an existing-review skip rather than an error.
        if (insErr.code === "23505") {
          skippedExistingReview++;
        } else {
          console.warn(
            `[bp6_backfill_deals] insert error deal_id=${deal.id}:`,
            insErr.message
          );
          stats.errors++;
        }
        continue;
      }
      if (!brand) stats.queued_without_brand++;
      stats.queued++;
      queuedDealIds.push(deal.id);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[bp6_backfill_deals] unexpected error deal_id=${deal.id}:`, msg);
      stats.errors++;
    }
  }

  stats.skipped_existing_review = skippedExistingReview;
  stats.duration_ms = Date.now() - t0;
  await writeBackfillAuditLog(supa, "deals", correlationId, stats, [], queuedDealIds);
  return stats;
}

/**
 * Word-boundary heuristic property matcher. Mirrors the
 * src/lib/sponsorship-resolver.ts heuristic without depending on a
 * private export. Returns the best match (highest confidence,
 * longest matched text on tie) or null.
 */
function matchProperty(
  haystack: string,
  properties: PropertyRow[]
): { id: string; confidence: number } | null {
  if (!haystack) return null;
  const hits: { id: string; confidence: number; match_text: string }[] = [];
  for (const row of properties) {
    if (boundaryMatch(haystack, row.canonical_name)) {
      hits.push({ id: row.id, confidence: 1.0, match_text: row.canonical_name });
      continue;
    }
    for (const alias of row.aliases ?? []) {
      if (boundaryMatch(haystack, alias)) {
        hits.push({ id: row.id, confidence: 0.9, match_text: alias });
        break;
      }
    }
  }
  if (hits.length === 0) return null;
  hits.sort(
    (a, b) =>
      b.confidence - a.confidence || b.match_text.length - a.match_text.length
  );
  const top = hits[0];
  return { id: top.id, confidence: top.confidence };
}

function boundaryMatch(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i").test(haystack);
}

/**
 * Single audit_log row per backfill invocation. Carries the surface
 * (items|deals), correlation_id, full stats payload, and the lists of
 * eligible / queued IDs so a reviewer can reconstruct exactly which
 * rows the batch touched.
 */
async function writeBackfillAuditLog(
  supa: ServiceClient,
  surface: "items" | "deals",
  correlationId: string,
  stats: ItemsBackfillStats | DealsBackfillStats,
  itemIdsProcessed: string[],
  dealIdsQueued: string[]
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: `bp6_backfill_${surface}`,
      tool: `backfill_${surface}_batch`,
      args: {
        correlation_id: correlationId,
        surface,
        stats,
        item_ids_processed: itemIdsProcessed,
        deal_ids_queued: dealIdsQueued,
      },
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[bp6_backfill_${surface}] correlation_id=${correlationId} audit_log insert error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[bp6_backfill_${surface}] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }
}
