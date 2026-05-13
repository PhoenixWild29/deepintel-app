// Path A — mirror PR Newswire press-release items into the
// knowledge_items corpus.
//
// Per Spec_Order_4 §2.2: "PR Newswire press releases are inherently
// reference content; treating them as transient signals only is a
// category error." This helper runs at the tail of the reasoner's
// items-table upsert and writes a corpus row for every freshly
// ingested PR Newswire item.
//
// Dedup contract: we never write a corpus row when one already
// exists for the same items.id (source_item_id index). The cron's
// items-level dedup already filters previously-seen externals, but
// this second guard protects against a prior cron run that wrote
// the items row but failed to mirror (so the items.id is "fresh"
// here but actually was processed before).
//
// Verification status: every mirrored row lands as 'unverified'
// per spec §2.1. Admins promote to 'reviewed' or 'canonical' via
// the /knowledge-admin surface. Production user queries never
// surface unverified rows.

import type { SupabaseClient } from "@supabase/supabase-js";

interface MirrorInputItem {
  id: string;
  source: string;
  headline: string;
  raw_summary: string;
  url: string;
  embedding: number[] | null;
}

export interface MirrorResult {
  scanned: number;
  inserted: number;
  skipped_existing: number;
  errors: number;
}

const PR_NEWSWIRE_SOURCE = "pr_newswire";

export async function mirrorPrNewswireToCorpus(
  itemIds: string[],
  supa: SupabaseClient
): Promise<MirrorResult> {
  const result: MirrorResult = {
    scanned: 0,
    inserted: 0,
    skipped_existing: 0,
    errors: 0,
  };
  if (itemIds.length === 0) return result;

  // Fetch the items rows we want to mirror. Filter to pr_newswire
  // server-side so non-press-release items don't even round-trip.
  const { data, error } = await supa
    .from("items")
    .select("id, source, headline, raw_summary, url, embedding")
    .in("id", itemIds)
    .eq("source", PR_NEWSWIRE_SOURCE);
  if (error) {
    console.warn(`[knowledge_mirror] items read failed: ${error.message}`);
    return { ...result, errors: itemIds.length };
  }
  const candidates = (data as MirrorInputItem[] | null) ?? [];
  result.scanned = candidates.length;
  if (candidates.length === 0) return result;

  // Existing-mirror guard: pull any knowledge_items rows that
  // already point at these source_item_ids and skip them.
  const candidateIds = candidates.map((c) => c.id);
  const { data: existing, error: existErr } = await supa
    .from("knowledge_items")
    .select("source_item_id")
    .in("source_item_id", candidateIds);
  if (existErr) {
    console.warn(`[knowledge_mirror] existing-guard read failed: ${existErr.message}`);
    return { ...result, errors: candidates.length };
  }
  const alreadyMirrored = new Set(
    ((existing as { source_item_id: string }[] | null) ?? [])
      .map((r) => r.source_item_id)
      .filter((id): id is string => typeof id === "string")
  );

  const toInsert = candidates
    .filter((c) => {
      if (alreadyMirrored.has(c.id)) {
        result.skipped_existing += 1;
        return false;
      }
      return true;
    })
    .map((c) => ({
      source_kind: "press_release" as const,
      title: c.headline,
      body_markdown: c.raw_summary && c.raw_summary.trim().length > 0
        ? c.raw_summary
        // raw_summary occasionally comes back as an empty string from
        // the PR Newswire RSS feed when the publisher omits the
        // <description> tag. Fall back to the headline as the body
        // so the row still satisfies the body-nonempty CHECK and is
        // searchable; admins can edit later.
        : c.headline,
      // Reuse the embedding already computed for the items row to
      // avoid a duplicate OpenAI call. If the items row didn't get
      // an embedding (rare — embedMany failure), the corpus row
      // lands without one and the match_knowledge_items RPC will
      // skip it until backfilled.
      embedding: c.embedding,
      source_url: c.url,
      source_item_id: c.id,
      verification_status: "unverified" as const,
    }));

  if (toInsert.length === 0) return result;

  const { error: insertErr, count } = await supa
    .from("knowledge_items")
    .insert(toInsert, { count: "exact" });
  if (insertErr) {
    console.warn(`[knowledge_mirror] insert failed: ${insertErr.message}`);
    return { ...result, errors: toInsert.length };
  }
  result.inserted = count ?? toInsert.length;
  return result;
}
