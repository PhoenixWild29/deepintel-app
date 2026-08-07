// The Reasoner — for v0.1 it's a single LLM pass per item.
// Future: split into Planner / Retriever / Reasoner / Reflector / Finalizer / Evaluator.

import { getServiceClient } from "./supabase";
import { scoreItem, type AnthropicFailureReason } from "./claude";
import { embedMany } from "./embeddings";
import { computeBriefingForPersona, utcDateString } from "./briefing-compute";
import { generateMorningBrief, type BriefInputItem } from "./morning-brief";
import { resolveAccountsForItems } from "./account-resolver";
import { recommendOwnersForItems } from "./owner-recommender";
import { mirrorPrNewswireToCorpus } from "./knowledge-pr-newswire-mirror";
import { resolveSponsorshipEntities } from "./sponsorship-resolver";
import { detectAmbushSignals } from "./ambush-detector";
import { assessAmbushRightsForItems } from "./ambush-rights-classifier";
import { classifyActivationSignals } from "./activation-classifier";
import { resolveRelationshipCandidates } from "./relationship-resolver";
import type { RawItem } from "@/types";
import { PERSONA_IDS } from "@/lib/personas";
const BRIEF_INPUT_ITEM_LIMIT = 12;

export const MAX_PER_RUN = 55;
export const SCORING_TIER_RESERVATIONS = {
  1: 39,
  2: 12,
  3: 4,
} as const;

const PROTECTED_TIER_ONE_SOURCES = [
  "focus_area_news",
  "anchor_sponsor_news",
  "competitor_intel_news",
] as const;

/**
 * Preserve a scoring lane for every source tier when all tiers have work.
 * Focus-area items lead tier 1, then the source orchestrator's round-robin
 * order prevents any other publisher from monopolizing its tier. Unused
 * reservations flow back to higher-priority remaining items.
 */
export function selectItemsForScoring(items: RawItem[]): RawItem[] {
  if (!items.some((item) => item.priority_tier)) return items.slice(0, MAX_PER_RUN);

  const byTier: Record<1 | 2 | 3, RawItem[]> = { 1: [], 2: [], 3: [] };
  for (const item of items) byTier[item.priority_tier ?? 3].push(item);
  byTier[1] = [
    ...PROTECTED_TIER_ONE_SOURCES.flatMap((source) =>
      byTier[1].filter((item) => item.source === source)
    ),
    ...byTier[1].filter((item) =>
      !PROTECTED_TIER_ONE_SOURCES.includes(item.source as typeof PROTECTED_TIER_ONE_SOURCES[number])
    ),
  ];

  const selected: RawItem[] = [];
  const remaining: Record<1 | 2 | 3, RawItem[]> = { 1: [], 2: [], 3: [] };
  for (const tier of [1, 2, 3] as const) {
    const reserved = SCORING_TIER_RESERVATIONS[tier];
    selected.push(...byTier[tier].slice(0, reserved));
    remaining[tier] = byTier[tier].slice(reserved);
  }
  for (const tier of [1, 2, 3] as const) {
    if (selected.length >= MAX_PER_RUN) break;
    selected.push(...remaining[tier].slice(0, MAX_PER_RUN - selected.length));
  }
  return selected.slice(0, MAX_PER_RUN);
}

export interface ReasonResult {
  inserted: number;
  scored: number;
  skipped_existing: number;
  errors: number;
  // First scoring/upsert error message seen this run, if any. Surfaced in the
  // cron's NDJSON `complete` event so an outage (e.g. Anthropic credit
  // exhaustion, expired key, retired model) is diagnosable from the response
  // alone, without digging through Vercel logs.
  sample_error?: string;
  failure_reason?: AnthropicFailureReason;
  dedup_errors?: string[];
}

const FAILURE_REASON_PRIORITY: AnthropicFailureReason[] = [
  "anthropic_auth",
  "anthropic_quota",
  "unknown",
];

function classifiedFailureReason(error: unknown): AnthropicFailureReason {
  if (error !== null && typeof error === "object" && "failure_reason" in error) {
    const reason = (error as { failure_reason?: unknown }).failure_reason;
    if (FAILURE_REASON_PRIORITY.includes(reason as AnthropicFailureReason)) {
      return reason as AnthropicFailureReason;
    }
  }
  return "unknown";
}

function dominantFailureReason(
  counts: Record<AnthropicFailureReason, number>
): AnthropicFailureReason | undefined {
  if (counts.anthropic_auth > 0 || counts.anthropic_quota > 0) {
    return counts.anthropic_auth >= counts.anthropic_quota
      ? "anthropic_auth"
      : "anthropic_quota";
  }
  return counts.unknown > 0 ? "unknown" : undefined;
}

/**
 * Take raw items from source agents, score them with Claude, and write to Supabase.
 * - Skips items whose external_id already exists (dedup).
 * - Limits to MAX_PER_RUN to keep cron under maxDuration.
 * - Concurrency-limited to avoid rate-limiting Claude.
 */
export async function reasonAndStore(rawItems: RawItem[]): Promise<ReasonResult> {
  const supa = getServiceClient();
  const result: ReasonResult = { inserted: 0, scored: 0, skipped_existing: 0, errors: 0 };

  // Filter to only new external_ids. Chunk the IN query — Supabase REST URLs
  // have a length cap (PostgREST default ~8KB), and external_ids that include
  // full URLs (e.g. Google News, ~237 chars/each, URL-encoded ~700+ bytes)
  // easily exceed it. A single .in() with too many long values silently
  // returns empty data, defeating dedup and burning Claude calls.
  // Chunk = 20 keeps any single request at ~5KB encoded, well under the cap.
  const externalIds = rawItems.map((i) => i.external_id);
  const existingSet = new Set<string>();
  const DEDUP_BATCH = 20;
  let dedupChunks = 0;
  let dedupFailures = 0;
  const dedupErrors: string[] = [];
  for (let i = 0; i < externalIds.length; i += DEDUP_BATCH) {
    dedupChunks++;
    const chunk = externalIds.slice(i, i + DEDUP_BATCH);
    const { data, error } = await supa
      .from("items")
      .select("external_id")
      .in("external_id", chunk);
    if (error) {
      console.warn(`[reasoner] dedup chunk ${i}: ${error.message}`);
      dedupFailures++;
      dedupErrors.push(`dedup chunk ${i}: ${error.message}`.slice(0, 300));
      continue;
    }
    for (const row of (data as { external_id: string }[] | null) || []) {
      existingSet.add(row.external_id);
    }
  }
  if (dedupChunks > 0 && dedupFailures === dedupChunks) {
    result.errors = dedupFailures;
    result.dedup_errors = dedupErrors;
    result.sample_error = dedupErrors[0];
    console.warn(`[reasoner] all ${dedupChunks} dedup chunks failed; aborting scoring phase`);
    return result;
  }
  const newItems = rawItems.filter((i) => !existingSet.has(i.external_id));
  result.skipped_existing = rawItems.length - newItems.length;

  // Apply tier reservations without increasing the existing LLM budget.
  const toScore = selectItemsForScoring(newItems);

  // Score with limited concurrency (3 concurrent Claude calls).
  const CONCURRENCY = 3;
  type ScoredRow = {
    external_id: string;
    source: string;
    source_name: string;
    url: string;
    headline: string;
    raw_summary: string;
    ai_summary: string;
    ai_actions: Record<string, string>;
    severity: string;
    source_category: string;
    persona_relevance: string[];
    tags: string[];
    published_at: string;
    reasoned_at: string;
    embedding?: number[] | null;
  };
  const scored: ScoredRow[] = [];
  const failureCounts: Record<AnthropicFailureReason, number> = {
    anthropic_auth: 0,
    anthropic_quota: 0,
    unknown: 0,
  };

  for (let i = 0; i < toScore.length; i += CONCURRENCY) {
    const batch = toScore.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map(async (item) => {
        try {
          const score = await scoreItem(item);
          result.scored++;
          return {
            external_id: item.external_id,
            source: item.source,
            source_name: item.source_name,
            url: item.url,
            headline: item.headline,
            raw_summary: item.raw_summary,
            ai_summary: score.ai_summary,
            ai_actions: score.ai_actions as Record<string, string>,
            severity: score.severity,
            source_category: score.source_category || item.source_category,
            persona_relevance: score.persona_relevance,
            tags: Array.from(new Set([...(item.tags || []), ...(score.tags || [])])),
            published_at: item.published_at,
            reasoned_at: new Date().toISOString(),
          };
        } catch (e: unknown) {
          result.errors++;
          failureCounts[classifiedFailureReason(e)]++;
          const msg = e instanceof Error ? e.message : String(e);
          if (!result.sample_error) result.sample_error = msg.slice(0, 300);
          console.warn(`[reasoner] failed to score ${item.external_id}:`, msg);
          return null;
        }
      })
    );
    for (const s of settled) {
      if (s.status === "fulfilled" && s.value) scored.push(s.value);
    }
  }

  result.failure_reason = dominantFailureReason(failureCounts);

  if (scored.length === 0) return result;

  // Generate embeddings for the scored items (best-effort — if it fails
  // the items still get inserted with NULL embedding, and a separate
  // /api/admin/backfill-embeddings sweep can fill them in later).
  // One batched OpenAI call for all scored items in this run.
  const embeddingInputs = scored.map((s) => `${s.headline}\n\n${s.ai_summary}`);
  const embeddings = await embedMany(embeddingInputs);
  scored.forEach((s, i) => {
    s.embedding = embeddings[i] ?? null;
  });

  // Bulk upsert with ignoreDuplicates so a single conflicting external_id
  // can't atomically nuke the whole batch (defense in depth — the dedup
  // pre-check above should already have filtered duplicates, but a race
  // between concurrent cron runs could still slip one through).
  const { error } = await supa
    .from("items")
    .upsert(scored, { onConflict: "external_id", ignoreDuplicates: true });
  if (error) {
    console.error("[reasoner] upsert error:", error.message);
    if (!result.sample_error) result.sample_error = `upsert: ${error.message}`.slice(0, 300);
    result.errors += scored.length;
  } else {
    result.inserted = scored.length;
  }

  // Resolve accounts + owner recommendations for the items we just
  // upserted. Best-effort: failures log a warning and the cron run
  // still returns success. We re-fetch the IDs because upsert with
  // ignoreDuplicates doesn't return them.
  try {
    const externalIdsToResolve = scored.map((s) => s.external_id);
    const { data: idRows, error: idErr } = await supa
      .from("items")
      .select("id, external_id")
      .in("external_id", externalIdsToResolve);
    if (idErr) {
      console.warn(`[reasoner] id-fetch for resolver failed: ${idErr.message}`);
    } else {
      const newIds = ((idRows as { id: string; external_id: string }[] | null) || []).map((r) => r.id);
      if (newIds.length > 0) {
        const linkStats = await resolveAccountsForItems(newIds, supa);
        const ownerStats = await recommendOwnersForItems(newIds, supa);
        console.log(
          `[reasoner] resolver scanned=${newIds.length} ` +
          `links=${linkStats.links_inserted} ` +
          `owners=${ownerStats.recommendations_written} ` +
          `errors=${linkStats.errors + ownerStats.errors}`
        );

        // Order 4 Path A: mirror PR Newswire press releases into
        // the knowledge_items corpus. Spec_Order_4 §2.2 frames PR
        // Newswire items as inherently reference content. Failures
        // here log a warning; the cron run still returns success.
        try {
          const mirror = await mirrorPrNewswireToCorpus(newIds, supa);
          if (mirror.scanned > 0) {
            console.log(
              `[knowledge_mirror] scanned=${mirror.scanned} ` +
              `inserted=${mirror.inserted} ` +
              `skipped_existing=${mirror.skipped_existing} ` +
              `errors=${mirror.errors}`
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[knowledge_mirror] threw:`, msg);
        }

        // Order 5 BP-2: resolve sponsorship entities for newly-inserted
        // items. Forward-only mode — only the items just scored go
        // through the resolver here. Historical items get processed by
        // the BP-6 backfill. Failures log a warning; the cron run still
        // returns success. Spec §2.4 "if the LLM call fails, the item
        // still lands in items normally; the entity link is just
        // missing and can be added later."
        try {
          const resolved = await resolveSponsorshipEntities(newIds, supa);
          if (resolved.scanned > 0) {
            console.log(
              `[sponsorship_resolver] scanned=${resolved.scanned} ` +
              `auto_linked=${resolved.auto_linked} ` +
              `queued_pending=${resolved.queued_pending} ` +
              `llm_invoked=${resolved.llm_invoked} ` +
              `not_sponsorship_event=${resolved.not_sponsorship_event} ` +
              `skipped_category=${resolved.skipped_category} ` +
              `skipped_existing_review=${resolved.skipped_existing_review} ` +
              `errors=${resolved.errors}`
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[sponsorship_resolver] threw:`, msg);
        }

        // Live Ambush Radar detection is best-effort. A classifier, database,
        // or audit failure must never turn a successful source refresh into a
        // failed cron run.
        try {
          const detected = await detectAmbushSignals(newIds, supa);
          if (detected.scanned > 0) {
            console.log(
              `[ambush_detector] scanned=${detected.scanned} ` +
                `skipped_no_property=${detected.skipped_no_property} ` +
                `candidates=${detected.candidates} ` +
                `llm_invoked=${detected.llm_invoked} ` +
                `inserted=${detected.inserted} ` +
                `not_ambush=${detected.not_ambush} ` +
                `skipped_existing=${detected.skipped_existing} ` +
                `errors=${detected.errors}`
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[ambush_detector] threw:`, msg);
        }

        // Separate, additive rights axis. This reads only newly detected
        // Ambush Radar rows, resolves canonical entities without guessing,
        // and proposes review_pending assessments without changing grade.
        try {
          const rights = await assessAmbushRightsForItems(newIds, supa);
          if (rights.scanned > 0) {
            console.log(
              `[ambush_rights_classifier] scanned=${rights.scanned} ` +
                `resolved=${rights.resolved} unresolved=${rights.unresolved} ` +
                `assessed=${rights.assessed} unchanged=${rights.unchanged} ` +
                `errors=${rights.errors}`
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[ambush_rights_classifier] threw:`, msg);
        }

        // Run F: classify activation / ambush signals into review_pending
        // activation_signals rows. Queue-only and best-effort, parallel in
        // posture to the resolver stages above.
        try {
          const activation = await classifyActivationSignals(newIds, supa);
          if (activation.scanned > 0) {
            console.log(
              `[activation_classifier] scanned=${activation.scanned} ` +
              `queued_pending=${activation.queued_pending} ` +
              `llm_invoked=${activation.llm_invoked} ` +
              `skipped_existing=${activation.skipped_existing} ` +
              `skipped_missing_entity=${activation.skipped_missing_entity} ` +
              `skipped_no_activation_keywords=${activation.skipped_no_activation_keywords} ` +
              `errors=${activation.errors}`
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[activation_classifier] threw:`, msg);
        }

        // Order 6 P6-2: resolve public people / relationship candidates
        // for newly inserted items. Strictly queue-only: the resolver
        // never writes canonical account_people or relationships rows.
        try {
          const resolved = await resolveRelationshipCandidates(newIds, supa);
          if (resolved.scanned > 0) {
            console.log(
              `[relationship_resolver] scanned=${resolved.scanned} ` +
              `queued_pending=${resolved.queued_pending} ` +
              `audit_only_matches=${resolved.audit_only_matches} ` +
              `llm_invoked=${resolved.llm_invoked} ` +
              `skipped_personless=${resolved.skipped_personless} ` +
              `skipped_seniority=${resolved.skipped_seniority} ` +
              `skipped_existing_queue=${resolved.skipped_existing_queue} ` +
              `errors=${resolved.errors}`
            );
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn(`[relationship_resolver] threw:`, msg);
        }
      }
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[reasoner] resolver step failed:`, msg);
  }

  // After items land, regenerate the morning brief for each persona. This is
  // best-effort: a failure on any one persona logs a warning and the cron
  // run still returns successfully — briefings table just won't have
  // today's row for that persona, and /api/briefing falls back to live
  // computation.
  try {
    await regenerateMorningBriefs(supa);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[reasoner] morning-brief regenerate batch failed:`, msg);
  }

  return result;
}

async function regenerateMorningBriefs(supa: ReturnType<typeof getServiceClient>): Promise<void> {
  const today = utcDateString();
  for (const personaId of PERSONA_IDS) {
    try {
      const result = await computeBriefingForPersona(personaId);
      if (!result) continue;
      const { profile, computed } = result;

      // Build the brief input from the top N priority items. The morning
      // brief is a summary of the day's signal, not a render of every
      // section — 12 items is plenty for a 3-5 sentence brief.
      const briefItems: BriefInputItem[] = computed.ordered_items
        .slice(0, BRIEF_INPUT_ITEM_LIMIT)
        .map((it) => ({
          severity: it.severity,
          source_category: it.source_category,
          headline: it.headline,
          ai_summary: it.ai_summary,
          action_for_them: (it.ai_actions as Record<string, string> | undefined)?.[personaId] ?? null,
        }));

      const brief = await generateMorningBrief(personaId, profile.name, profile.role, briefItems);

      // Store the EXACT items the brief was written about, so the API
      // renders cards from the same set — eliminates brief-vs-cards
      // mismatch when items shift between cron runs.
      const top_three_ids = computed.top_three.map((i) => i.id);
      const section_ids: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(computed.sections)) {
        section_ids[k] = v.map((i) => i.id);
      }

      const { error: upsertError } = await supa
        .from("briefings")
        .upsert(
          {
            user_id: personaId,
            date: today,
            top_three_ids,
            section_ids,
            morning_brief: brief.text,
            generated_at: new Date().toISOString(),
          },
          { onConflict: "user_id,date" }
        );

      if (upsertError) {
        console.warn(`[morning-brief] persona=${personaId} upsert error: ${upsertError.message}`);
        continue;
      }

      console.log(
        `[morning-brief] persona=${personaId} items=${briefItems.length} ` +
        `tokens_in=${brief.tokensIn} tokens_out=${brief.tokensOut} ` +
        `cache_read=${brief.cacheReadTokens} cache_create=${brief.cacheCreateTokens} ` +
        `duration_ms=${brief.durationMs} fallback=${brief.fallback}`
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn(`[morning-brief] persona=${personaId} unexpected error:`, msg);
    }
  }
}
