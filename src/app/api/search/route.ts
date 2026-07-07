// POST /api/search { query, mode? }
//
// Semantic search across two corpora:
//
//   - mode="feed" (default, back-compat)
//     pgvector over `items` -> Ask Curator -> kept/dropped cards.
//     Identical to v0.1 behavior. The mode field is accepted but
//     unused on the keyword-fallback path.
//
//   - mode="knowledge_base" (Spec_Order_4)
//     pgvector over `knowledge_items` -> Ask Curator -> if curator
//     returns >=1 kept item, the Knowledge Base synthesis pass runs
//     and writes a cited markdown answer. Output also includes a
//     citations array hydrated from the cited corpus IDs so the UI
//     can render the Citations block + side-drawer detail.
//
// Both modes audit (PII-safe query hashing) via audit_log:
//   - feed mode: agent_id="ask_curator", tool="curate_search_results"
//   - knowledge_base mode: curator audit (same as feed) PLUS a
//     parallel synthesis audit with agent_id="knowledge_base",
//     tool="synthesize_answer". The two audits share correlation
//     via the same query_hash. Spec §5: "Audit log captures every
//     synthesis call with PII-safe query hashing, parallel to the
//     existing curator audit."
//
// Fail-soft contract (Spec §5):
//   - If the embedding call fails on either mode, fall back to
//     keyword ILIKE over items only (KB mode degrades to feed
//     keyword fallback; the chatbot must never produce an answer
//     with no citations).
//   - If the curator returns no kept items in KB mode, the
//     synthesis pass does NOT run. The UI renders the standard
//     "no results" state. Skipping the LLM call here is the
//     fail-soft contract Spec §5 enforces.
//   - If synthesis returns validation_error / timeout / error, the
//     answer renders the "knowledge base does not have this
//     information" fallback and the citations block is hidden.
//
// Auth: middleware-gated (B4b).

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { embed } from "@/lib/embeddings";
import { curateSearchResults, type CuratorInputItem } from "@/lib/curator";
import {
  searchKnowledgeItems,
  keywordSearchKnowledgeItems,
  getKnowledgeItemsByIds,
} from "@/lib/knowledge-items-store";
import {
  synthesizeKnowledgeBaseAnswer,
  type KbCuratorKeptItem,
} from "@/lib/knowledge-base-agent";
import { buildKeywordPattern, mergeKeywordItems } from "./keyword";
import {
  SEVERITY_RANK,
  type Item,
  type KnowledgeItemMatch,
  type KnowledgeBaseCitation,
  type PersonaId,
  type SourceCategory,
} from "@/types";

interface SemanticItem extends Item {
  similarity?: number;
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEARCH_QUERY_MAX = 500;

function hashQuery(q: string): string {
  return createHash("sha256").update(q).digest("hex").slice(0, 16);
}

// The curator expects the Reasoner-owned shape (severity, category,
// persona_relevance). Knowledge items don't carry those concepts, so
// we map onto neutral defaults that don't bias the curator: severity
// "medium", a source_category derived from source_kind, persona_relevance
// empty, tags = [source_kind]. The curator's job is the same regardless
// — re-rank for relevance and annotate.
function knowledgeKindToCategory(
  kind: KnowledgeItemMatch["source_kind"]
): SourceCategory {
  switch (kind) {
    case "press_release":
      return "deals";
    case "deal_history":
      return "deals";
    case "case_study":
      return "client";
    case "terminology":
    case "internal_reference":
    default:
      return "internal";
  }
}

function buildCuratorInputsFromKnowledge(
  matches: KnowledgeItemMatch[]
): { inputs: CuratorInputItem[]; byId: Map<string, KnowledgeItemMatch> } {
  const byId = new Map<string, KnowledgeItemMatch>();
  const inputs: CuratorInputItem[] = matches.map((m, i) => {
    byId.set(m.id, m);
    // Curator's ai_summary slot is a 350-char excerpt; use the body
    // markdown's leading content for that purpose.
    const excerpt = (m.body_markdown || "").slice(0, 350);
    return {
      id: m.id,
      rank: i + 1,
      similarity: typeof m.similarity === "number" ? m.similarity : null,
      headline: m.title,
      ai_summary: excerpt,
      severity: "medium",
      source_category: knowledgeKindToCategory(m.source_kind),
      source_name: "Knowledge Base",
      published_at: m.ingested_at || null,
      tags: [m.source_kind, ...(m.verification_status === "canonical" ? ["canonical"] : [])],
      persona_relevance: [] as PersonaId[],
    };
  });
  return { inputs, byId };
}

interface SynthesisAuditCtx {
  queryHash: string;
  mode: "knowledge_base";
  inputCorpusIds: string[];
  curatorKeptCorpusIds: string[];
  citedCorpusIds: string[];
  agentStatus: string;
  validationReason: string | null;
  verifierStatus: string;
  firstVerifierStatus: string;
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  cacheCreate: number;
  durationMs: number;
}

async function writeSynthesisAudit(ctx: SynthesisAuditCtx): Promise<void> {
  const supa = getServiceClient();
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "knowledge_base",
      tool: "synthesize_answer",
      args: {
        query_hash: ctx.queryHash,
        mode: ctx.mode,
        input_corpus_ids: ctx.inputCorpusIds,
        curator_kept_corpus_ids: ctx.curatorKeptCorpusIds,
        cited_corpus_ids: ctx.citedCorpusIds,
        agent_status: ctx.agentStatus,
        validation_reason: ctx.validationReason,
        verifier_status: ctx.verifierStatus,
        first_verifier_status: ctx.firstVerifierStatus,
        tokens_in: ctx.tokensIn,
        tokens_out: ctx.tokensOut,
        cache_read_tokens: ctx.cacheRead,
        cache_create_tokens: ctx.cacheCreate,
        duration_ms: ctx.durationMs,
      },
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[knowledge_base] synthesis audit insert returned error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[knowledge_base] synthesis audit insert threw:`, msg);
  }
}

export async function POST(req: NextRequest) {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const query = String(body.query || "").trim();
  const modeRaw = String(body.mode || "feed");
  const mode: "feed" | "knowledge_base" =
    modeRaw === "knowledge_base" ? "knowledge_base" : "feed";

  if (!query) return NextResponse.json({ items: [], total: 0, mode });
  if (query.length > SEARCH_QUERY_MAX) {
    return NextResponse.json(
      { error: `query exceeds ${SEARCH_QUERY_MAX} chars` },
      { status: 400 }
    );
  }

  const queryEmbedding = await embed(query);
  const supa = getServiceClient();
  const queryHash = hashQuery(query);

  // -----------------------------------------------------------------
  // Knowledge Base mode — pgvector over knowledge_items + curator +
  // synthesis. Codex Order 4 #2: KB mode NEVER falls through to the
  // feed keyword fallback. If the embedding call fails or the RPC
  // errors or the corpus is empty, we return a KB-shaped empty
  // response with synthesis.status="empty_corpus" so the chatbot's
  // citation contract is preserved. The chatbot must never surface
  // results from the items table (non-corpus, no verification gate)
  // for a Knowledge Base query.
  // -----------------------------------------------------------------
  if (mode === "knowledge_base") {
    let matches: KnowledgeItemMatch[] = [];
    // Codex Order 4 #2 (round 2 still-open): when the OpenAI embedding
    // call fails, fall back to a KEYWORD search over knowledge_items
    // (NOT over items). Same verification gate (reviewed + canonical
    // only), same supersede filter, same table. The KB chatbot
    // remains usable in a degraded mode during an embedding outage
    // without ever surfacing non-corpus results.
    let retrievalMode: "semantic" | "keyword" = "semantic";
    if (!queryEmbedding) {
      retrievalMode = "keyword";
      console.warn("[search/kb] embedding unavailable; using KB keyword fallback");
      try {
        matches = await keywordSearchKnowledgeItems(query, 12);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[search/kb] keyword fallback error:", msg);
      }
    } else {
      try {
        matches = await searchKnowledgeItems(queryEmbedding, 12);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error("[search/kb] match_knowledge_items error:", msg);
        // Codex Order 4 #2: when the semantic RPC errors, also drop
        // to the KB keyword fallback over knowledge_items rather
        // than returning empty. Same verification gate as above.
        retrievalMode = "keyword";
        try {
          matches = await keywordSearchKnowledgeItems(query, 12);
        } catch (e2: unknown) {
          const msg2 = e2 instanceof Error ? e2.message : String(e2);
          console.error("[search/kb] keyword fallback after RPC error:", msg2);
        }
      }
    }

    if (matches.length > 0) {
      const { inputs: curatorInputs, byId: corpusById } =
        buildCuratorInputsFromKnowledge(matches);

      // KB mode passes minItemsToCurate=1. The default (3) was tuned
      // for feed-search where retrieval returns ~20 candidates and
      // the curator's value-add is dedup + re-rank. The KB corpus
      // starts sparse — a single canonical row that directly
      // answers a focused training question must be allowed through
      // the curator so synthesis can run on it. The synthesis
      // prompt depends on the curator's "why_matched" annotation,
      // so lowering the floor (not bypassing the curator) is the
      // right move.
      const curator = await curateSearchResults(query, curatorInputs, 1);
      console.log(
        `[search/kb] q_hash=${queryHash} retrieved=${matches.length} ` +
        `curator_status=${curator.status} curator_kept=${curator.curator?.kept.length ?? 0}`
      );

      // Curator audit (parallel to feed-mode behavior so analytics
      // queries stay uniform across modes). retrieval_mode lets the
      // audit table distinguish semantic-path runs from KB keyword-
      // fallback runs without parsing query_hash collisions.
      try {
        const { error: auditError } = await supa.from("audit_log").insert({
          agent_id: "ask_curator",
          tool: "curate_search_results",
          args: {
            query_hash: queryHash,
            mode: "knowledge_base",
            retrieval_mode: retrievalMode,
            input_item_ids: curatorInputs.map((c) => c.id),
            kept_item_ids: curator.curator?.kept.map((k) => k.item_id) ?? [],
            dropped_item_ids: curator.curator?.dropped.map((d) => d.item_id) ?? [],
            status: curator.status,
            duration_ms: curator.duration_ms,
            tokens_in: curator.tokens_in,
            tokens_out: curator.tokens_out,
            cache_read_tokens: curator.cache_read_tokens,
            cache_create_tokens: curator.cache_create_tokens,
          },
          security_flags: [],
        });
        if (auditError) {
          console.warn("[search/kb] curator audit insert returned error:", auditError.message);
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.warn("[search/kb] curator audit insert threw:", msg);
      }

      // Build the kept set the synthesis agent sees. Only run
      // synthesis when the curator returned ok + at least one kept
      // item (fail-soft per Spec §5).
      const keptForSynthesis: KbCuratorKeptItem[] =
        curator.status === "ok" && curator.curator
          ? curator.curator.kept
              .map((k) => {
                const corpus = corpusById.get(k.item_id);
                if (!corpus) return null;
                return {
                  corpus_id: corpus.id,
                  title: corpus.title,
                  body_excerpt: corpus.body_markdown,
                  source_kind: corpus.source_kind,
                  why_matched: k.why_matched,
                  sportsbiz_relevance: k.sportsbiz_relevance,
                } satisfies KbCuratorKeptItem;
              })
              .filter((x): x is KbCuratorKeptItem => x !== null)
          : [];

      // Codex Order 4 #6: the synthesis pass runs ONLY when the
      // curator returned ok AND has at least one kept item. The
      // prior implementation always called the agent and relied on
      // the agent's internal kept.length === 0 short-circuit, which
      // blurred the audit/status contract for the curator-non-OK
      // path. Now: route-level gate, route-level audit/status
      // stamp, no synthesizeKnowledgeBaseAnswer() call wasted.
      const shouldRunSynthesis =
        curator.status === "ok" && keptForSynthesis.length > 0;
      const synthesis = shouldRunSynthesis
        ? await synthesizeKnowledgeBaseAnswer(query, keptForSynthesis)
        : {
            // empty_corpus surfaces both the "curator returned non-OK"
            // case (curator_status carries the specific failure for
            // analytics) and the "curator OK but kept set empty"
            // case. The UI renders the fallback state for either.
            answer_markdown: null as string | null,
            citations: [] as KnowledgeBaseCitation[],
            validation_reason: null as string | null,
            status: "empty_corpus" as const,
            verifier_status: "not_run" as const,
            first_verifier_status: "not_run" as const,
            cited_corpus_ids: [] as string[],
            tokens_in: 0,
            tokens_out: 0,
            cache_read_tokens: 0,
            cache_create_tokens: 0,
            duration_ms: 0,
          };

      console.log(
        `[search/kb] q_hash=${queryHash} synthesis_status=${synthesis.status} ` +
        `verifier_status=${synthesis.verifier_status} ` +
        `first_verifier_status=${synthesis.first_verifier_status} ` +
        `synthesis_ran=${shouldRunSynthesis} ` +
        `kept_for_synthesis=${keptForSynthesis.length} ` +
        `cited=${synthesis.cited_corpus_ids.length} ` +
        `tokens_in=${synthesis.tokens_in} tokens_out=${synthesis.tokens_out} ` +
        `duration_ms=${synthesis.duration_ms}`
      );

      // Synthesis audit (parallel to curator audit, agent_id distinguishes).
      await writeSynthesisAudit({
        queryHash,
        mode: "knowledge_base",
        inputCorpusIds: curatorInputs.map((c) => c.id),
        curatorKeptCorpusIds: keptForSynthesis.map((k) => k.corpus_id),
        citedCorpusIds: synthesis.cited_corpus_ids,
        agentStatus: synthesis.status,
        validationReason: synthesis.validation_reason,
        verifierStatus: synthesis.verifier_status,
        firstVerifierStatus: synthesis.first_verifier_status,
        tokensIn: synthesis.tokens_in,
        tokensOut: synthesis.tokens_out,
        cacheRead: synthesis.cache_read_tokens,
        cacheCreate: synthesis.cache_create_tokens,
        durationMs: synthesis.duration_ms,
      });

      // Hydrate citations. Cited corpus IDs always come from the
      // kept set (validation enforced); we hydrate full title +
      // source_kind here for the UI. cited_in_answer marks which
      // kept rows were actually referenced in the synthesis output;
      // the rest still render in the Sources-used block.
      const citedSet = new Set(synthesis.cited_corpus_ids);
      const allKeptIds = keptForSynthesis.map((k) => k.corpus_id);
      let citations: KnowledgeBaseCitation[] = [];
      if (allKeptIds.length > 0) {
        try {
          const rows = await getKnowledgeItemsByIds(allKeptIds);
          citations = allKeptIds.map((id) => {
            const row = rows.get(id);
            return {
              corpus_id: id,
              title: row?.title ?? "(unknown)",
              source_kind: row?.source_kind ?? "internal_reference",
              cited_in_answer: citedSet.has(id),
            };
          });
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.warn("[search/kb] citation hydrate failed:", msg);
        }
      }

      return NextResponse.json({
        mode: "knowledge_base",
        retrieval_mode: retrievalMode,
        items: matches,
        total: matches.length,
        curator: curator.curator,
        curator_status: curator.status,
        synthesis: {
          answer_markdown:
            synthesis.status === "ok" ? synthesis.answer_markdown : null,
          status: synthesis.status,
          validation_reason: synthesis.validation_reason,
          citations,
        },
      });
    }
    // matches.length === 0 — fall through to the empty-result branch
    // below by returning a clean "no results" payload.
    return NextResponse.json({
      mode: "knowledge_base",
      retrieval_mode: retrievalMode,
      items: [] as KnowledgeItemMatch[],
      total: 0,
      curator: null,
      curator_status: "too_few_items",
      synthesis: {
        answer_markdown: null,
        status: "empty_corpus" as const,
        validation_reason: null,
        citations: [] as KnowledgeBaseCitation[],
      },
    });
  }

  // -----------------------------------------------------------------
  // Feed mode (default) — v0.1 behavior, unchanged.
  // -----------------------------------------------------------------
  if (queryEmbedding) {
    const { data, error } = await supa.rpc("match_items", {
      query_embedding: queryEmbedding,
      match_count: 20,
    });
    if (error) {
      console.error("[search] match_items rpc error:", error.message);
      // Fall through to keyword fallback.
    } else {
      const items = (data as SemanticItem[]) || [];
      const curatorInputs: CuratorInputItem[] = items.map((it, i) => ({
        id: it.id,
        rank: i + 1,
        similarity: typeof it.similarity === "number" ? it.similarity : null,
        headline: it.headline,
        ai_summary: it.ai_summary,
        severity: it.severity,
        source_category: it.source_category,
        source_name: it.source_name || null,
        published_at: it.published_at || null,
        tags: Array.isArray(it.tags) ? it.tags : [],
        persona_relevance: (Array.isArray(it.persona_relevance) ? it.persona_relevance : []) as PersonaId[],
      }));
      const run = await curateSearchResults(query, curatorInputs);
      console.log(
        `[ask_curator] q_hash=${queryHash} items=${items.length} status=${run.status} ` +
        `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
        `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
        `duration_ms=${run.duration_ms}`
      );

      try {
        const { error: auditError } = await supa.from("audit_log").insert({
          agent_id: "ask_curator",
          tool: "curate_search_results",
          args: {
            query_hash: queryHash,
            mode: "semantic",
            input_item_ids: curatorInputs.map((c) => c.id),
            kept_item_ids: run.curator?.kept.map((k) => k.item_id) ?? [],
            dropped_item_ids: run.curator?.dropped.map((d) => d.item_id) ?? [],
            status: run.status,
            duration_ms: run.duration_ms,
            tokens_in: run.tokens_in,
            tokens_out: run.tokens_out,
            cache_read_tokens: run.cache_read_tokens,
            cache_create_tokens: run.cache_create_tokens,
          },
          security_flags: [],
        });
        if (auditError) {
          console.warn("[ask_curator] audit_log insert returned error:", auditError.message);
        }
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        console.warn("[ask_curator] audit_log insert threw:", msg);
      }

      return NextResponse.json({
        items,
        total: items.length,
        mode: "semantic",
        curator: run.curator,
        curator_status: run.status,
      });
    }
  }

  // Keyword fallback — used when the embedding call failed or the
  // RPC errored. Always operates on items (not knowledge_items);
  // the KB chatbot mode degrades gracefully here, surfacing news
  // items with curator_status=skipped_keyword.
  const since = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
  const pattern = buildKeywordPattern(query);
  const [headlineRes, summaryRes] = await Promise.all([
    supa
      .from("items")
      .select("*")
      .gte("published_at", since)
      .ilike("headline", pattern)
      .order("published_at", { ascending: false })
      .limit(40),
    supa
      .from("items")
      .select("*")
      .gte("published_at", since)
      .ilike("ai_summary", pattern)
      .order("published_at", { ascending: false })
      .limit(40),
  ]);
  const error = headlineRes.error || summaryRes.error;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const list = mergeKeywordItems([
    (headlineRes.data as Item[] | null) || [],
    (summaryRes.data as Item[] | null) || [],
  ]);
  list.sort(
    (a, b) =>
      (SEVERITY_RANK[a.severity] ?? 3) -
      (SEVERITY_RANK[b.severity] ?? 3)
  );
  const capped = list.slice(0, 40);
  return NextResponse.json({
    items: capped,
    total: capped.length,
    mode: "keyword",
    curator: null,
    curator_status: "skipped_keyword",
  });
}
