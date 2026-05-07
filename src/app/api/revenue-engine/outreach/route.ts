// POST /api/revenue-engine/outreach
// Body: { item_id, implementation_md, expected_implementation_hash }
//
// Generates the per-prospect Outreach.mds email draft from the
// (already-generated) Implementation.md plus the verbatim Strategy.md
// content. The §3 verbatim system prompt (in src/lib/outreach-generator.ts)
// is the capability-grounding enforcement layer.
//
// RE-3a: the route now requires `expected_implementation_hash` from
// the client (the value Implementation returned in its response). The
// route recomputes the hash over the submitted `implementation_md`
// and rejects mismatches BEFORE the LLM call. Failures cost nothing.
// On success, the route returns its own `result_hash` so Approval and
// any future consumer can chain by construction.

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
import { generateOutreach } from "@/lib/outreach-generator";
import { getCommsHistoryForProspect } from "@/lib/comms-history";
import type { CommsHistorySummary } from "@/types";
import { isSha16, sha16 } from "@/lib/hashes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMPLEMENTATION_MD_MAX_CHARS = 6000;

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  const implementationMd = typeof body?.implementation_md === "string" ? body.implementation_md : "";
  const expectedImplHash =
    typeof body?.expected_implementation_hash === "string" ? body.expected_implementation_hash : "";

  if (!itemId || !UUID_RE.test(itemId)) {
    return NextResponse.json({ error: "item_id required and must be a UUID" }, { status: 400 });
  }
  if (!implementationMd.trim()) {
    return NextResponse.json({ error: "implementation_md required" }, { status: 400 });
  }
  if (implementationMd.length > IMPLEMENTATION_MD_MAX_CHARS) {
    return NextResponse.json(
      { error: `implementation_md too long (max ${IMPLEMENTATION_MD_MAX_CHARS} chars)` },
      { status: 400 }
    );
  }
  if (!isSha16(expectedImplHash)) {
    return NextResponse.json(
      { error: "expected_implementation_hash required (16 hex chars)" },
      { status: 400 }
    );
  }

  // RE-3a chain check: server recomputes the hash over the supplied
  // implementation_md using the SAME helper as the Implementation
  // route. Mismatch = stale or tampered Implementation, fail fast
  // before spending an LLM call. Server-computed hash (NOT the
  // client-supplied value) is what gets persisted.
  const implementationMdHash = sha16(implementationMd);
  if (implementationMdHash !== expectedImplHash.toLowerCase()) {
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} implementation_md hash mismatch ` +
      `expected=${expectedImplHash} computed=${implementationMdHash}`
    );
    return NextResponse.json(
      {
        error: "implementation_md hash mismatch — Implementation result has changed since it was generated",
      },
      { status: 400 }
    );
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
    console.error("[revenue-engine/outreach] hydrate error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }

  let strategyMd: string;
  try {
    strategyMd = await getStrategyMarkdown();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/outreach] strategy fetch error:", msg);
    return NextResponse.json({ error: `Strategy.md unavailable: ${msg}` }, { status: 500 });
  }

  // CH-3: fetch comms history for this prospect non-blocking. If the
  // read errors out, log + audit the failure and proceed with
  // commsHistory=null — the generator then behaves identically to
  // RE-3 + RE-3a (no §2.3 rule, no COMMS_HISTORY block). A history
  // read failure must not make Outreach generation unavailable.
  let commsHistory: CommsHistorySummary | null = null;
  let commsHistoryReadStatus: "ok" | "error" = "ok";
  let commsHistoryError: string | null = null;
  try {
    commsHistory = await getCommsHistoryForProspect(itemId);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    commsHistoryReadStatus = "error";
    commsHistoryError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} comms_history read failed:`,
      msg
    );
  }

  const run = await generateOutreach({ strategyMd, implementationMd, signal, commsHistory });

  // RE-3a: build the final response payload first; hash exactly once
  // over `responseMarkdown`. Same value goes to the audit row and the
  // response, identical to the Implementation route.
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
    // Both hashes returned for chain continuity. `result_hash` is the
    // canonical name (matches Implementation's contract); the legacy
    // `outreach_md_hash` is preserved for backward compatibility with
    // any in-flight UI state from before RE-3a.
    result_hash: resultHash,
    outreach_md_hash: resultHash,
    implementation_md_hash: implementationMdHash,
    correlation_id: correlationId,
  };

  console.log(
    `[revenue_engine_outreach] correlation_id=${correlationId} item_id=${itemId} ` +
    `status=${run.status} result_hash=${resultHash ?? "null"} ` +
    `implementation_md_hash=${implementationMdHash} ` +
    `markdown_length=${responseMarkdownLength} ` +
    `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
    `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
    `duration_ms=${run.duration_ms} ` +
    `comms_history_read=${commsHistoryReadStatus} ` +
    `comms_history_count=${commsHistory?.total_count ?? 0} ` +
    `comms_history_entries_used=${run.comms_history_entries_used} ` +
    `comms_history_rule_applied=${run.comms_history_rule_applied}`
  );

  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_outreach",
      tool: "generate_outreach",
      args: {
        correlation_id: correlationId,
        item_id: itemId,
        implementation_md_hash: implementationMdHash,
        prospect_linked: signal.accounts.length > 0,
        primary_account: signal.accounts[0]?.canonical_name ?? null,
        status: run.status,
        validation_reason: run.validation_reason ?? null,
        result_markdown_length: responseMarkdownLength,
        duration_ms: run.duration_ms,
        tokens_in: run.tokens_in,
        tokens_out: run.tokens_out,
        cache_read_tokens: run.cache_read_tokens,
        cache_create_tokens: run.cache_create_tokens,
        // CH-3 provenance: per Codex tightener, capture both counts
        // AND the actual row IDs / correlation IDs that influenced
        // generation so a reviewer can reconstruct the prior-touch
        // context the model saw. Read-status is recorded so a silent
        // history-read failure can't masquerade as "no prior touches."
        comms_history_read_status: commsHistoryReadStatus,
        comms_history_error: commsHistoryError,
        comms_history_count: commsHistory?.total_count ?? 0,
        comms_history_entries_used: run.comms_history_entries_used,
        comms_history_cap_engaged: commsHistory
          ? commsHistory.total_count > run.comms_history_entries_used
          : false,
        comms_history_rule_applied: run.comms_history_rule_applied,
        comms_history_most_recent_id: run.comms_history_most_recent_id,
        comms_history_entry_ids: run.comms_history_entry_ids,
        comms_history_correlation_ids: run.comms_history_correlation_ids,
      },
      result_hash: resultHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[revenue_engine_outreach] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[revenue_engine_outreach] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }

  return NextResponse.json(responsePayload);
}
