// POST /api/revenue-engine/implementation
// Body: { item_id: string }
//
// Generates the Implementation.md brief for the selected prospect by
// running the Research Agent against the prospect's full signal +
// verbatim Strategy.md content from the canonical Plan file.
//
// Auth-gated by B4b session. Service-role for the read; LLM call via
// the existing claude.ts wrapper. Audit-logs every run with a hash of
// the generated markdown (no raw body) so RLS / observability stays
// honest under B4a.

import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { getStrategyMarkdown } from "@/lib/strategy-md";
import {
  getProspectFullSignal,
  ProspectIneligibleError,
  ProspectNotFoundError,
} from "@/lib/revenue-engine";
import { generateImplementation } from "@/lib/implementation-generator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  if (!itemId || !UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }

  // Hydrate signal. Distinct error classes drive 404 vs 400.
  let signal;
  try {
    signal = await getProspectFullSignal(itemId);
  } catch (e: unknown) {
    if (e instanceof ProspectNotFoundError) {
      return NextResponse.json({ error: e.message }, { status: 404 });
    }
    if (e instanceof ProspectIneligibleError) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/implementation] hydrate error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  // Fetch Strategy.md from disk (RE-1 helper). Missing required
  // sections surface as a 500 with a clear log.
  let strategyMd: string;
  try {
    strategyMd = await getStrategyMarkdown();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/implementation] strategy fetch error:", msg);
    return NextResponse.json({ error: `Strategy.md unavailable: ${msg}` }, { status: 500 });
  }

  const run = await generateImplementation(strategyMd, signal);
  console.log(
    `[revenue_engine_implementation] item_id=${itemId} status=${run.status} ` +
    `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
    `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
    `duration_ms=${run.duration_ms}`
  );

  // Audit-log the run (B4a-compliant service-role write). Codex
  // tightener: store result_hash, never the raw markdown body. Inspect
  // the returned { error } in addition to try/catch — Supabase
  // insert() resolves with { error } rather than throwing on
  // PostgREST/RLS/schema failures.
  const supa = getServiceClient();
  const resultHash = run.markdown
    ? createHash("sha256").update(run.markdown).digest("hex").slice(0, 16)
    : null;
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_implementation",
      tool: "generate_implementation",
      args: {
        item_id: itemId,
        prospect_linked: signal.accounts.length > 0,
        linked_account_count: signal.accounts.length,
        primary_account: signal.accounts[0]?.canonical_name ?? null,
        status: run.status,
        validation_reason: run.validation_reason ?? null,
        duration_ms: run.duration_ms,
        tokens_in: run.tokens_in,
        tokens_out: run.tokens_out,
        cache_read_tokens: run.cache_read_tokens,
        cache_create_tokens: run.cache_create_tokens,
      },
      result_hash: resultHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn("[revenue_engine_implementation] audit_log insert returned error:", auditError.message);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[revenue_engine_implementation] audit_log insert threw:", msg);
  }

  return NextResponse.json({
    markdown: run.markdown,
    status: run.status,
    duration_ms: run.duration_ms,
    tokens_in: run.tokens_in,
    tokens_out: run.tokens_out,
    cache_read_tokens: run.cache_read_tokens,
    cache_create_tokens: run.cache_create_tokens,
  });
}
