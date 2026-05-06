// POST /api/revenue-engine/implementation
// Body: { item_id: string }
//
// Generates the Implementation.md brief for the selected prospect by
// running the Research Agent against the prospect's full signal +
// verbatim Strategy.md content from the canonical Plan file.
//
// Auth-gated by B4b session. Service-role for the read; LLM call via
// the existing claude.ts wrapper.
//
// RE-3a: the response includes `result_hash` so the Outreach route
// can validate cross-route hash continuity. The audit row's
// `result_hash` is the SAME value that goes into the response —
// computed once via the shared sha16() helper, threaded through.
// Length + correlation_id are stored as audit metadata for forensics;
// raw markdown content is never persisted in audit_log.

import { randomUUID } from "node:crypto";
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
import { sha16 } from "@/lib/hashes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  if (!itemId || !UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }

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

  let strategyMd: string;
  try {
    strategyMd = await getStrategyMarkdown();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/implementation] strategy fetch error:", msg);
    return NextResponse.json({ error: `Strategy.md unavailable: ${msg}` }, { status: 500 });
  }

  const run = await generateImplementation(strategyMd, signal);

  // RE-3a: build the final response payload FIRST. Compute the hash
  // exactly once over `responseMarkdown` (the same string that will
  // ship in the response body). Both the audit row and the response
  // reference the same `resultHash`, eliminating any conceptual drift
  // between hash input and response body.
  const responseMarkdown = run.markdown;
  const resultHash = responseMarkdown ? sha16(responseMarkdown) : null;
  const responseMarkdownLength = responseMarkdown ? responseMarkdown.length : 0;

  const responsePayload = {
    markdown: responseMarkdown,
    status: run.status,
    duration_ms: run.duration_ms,
    tokens_in: run.tokens_in,
    tokens_out: run.tokens_out,
    cache_read_tokens: run.cache_read_tokens,
    cache_create_tokens: run.cache_create_tokens,
    result_hash: resultHash,
    correlation_id: correlationId,
  };

  console.log(
    `[revenue_engine_implementation] correlation_id=${correlationId} item_id=${itemId} ` +
    `status=${run.status} result_hash=${resultHash ?? "null"} ` +
    `markdown_length=${responseMarkdownLength} ` +
    `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
    `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
    `duration_ms=${run.duration_ms}`
  );

  // Audit-log row uses the SAME resultHash as the response payload.
  // No raw markdown content is persisted; length + correlation_id are
  // safe forensics metadata.
  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_implementation",
      tool: "generate_implementation",
      args: {
        correlation_id: correlationId,
        item_id: itemId,
        prospect_linked: signal.accounts.length > 0,
        linked_account_count: signal.accounts.length,
        primary_account: signal.accounts[0]?.canonical_name ?? null,
        status: run.status,
        validation_reason: run.validation_reason ?? null,
        result_markdown_length: responseMarkdownLength,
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
      console.warn(
        `[revenue_engine_implementation] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_implementation] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }

  return NextResponse.json(responsePayload);
}
