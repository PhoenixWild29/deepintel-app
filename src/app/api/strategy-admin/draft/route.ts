// POST /api/strategy-admin/draft
//
// SD-2: admin-only endpoint that runs the Strategy Dev Agent against
// seven structured capability inputs + the verbatim Compliance and
// Privacy Boundary sourced server-side from the current approved
// strategy_versions row, and persists a new draft row on success.
//
// Auth + role: getSessionPersona() → 401; isStrategyAdmin(persona) →
// 403. v0.1 only Steve has admin role per src/lib/strategy-roles.ts.
//
// Body: { certifications, locations, capabilities, tech_stack_and_tools,
//         pricing_including_surge, recruiting_ability,
//         goals_and_expectations } — all optional strings. The agent
// emits "to be defined" for empty blocks per its locked §3 prompt.
// The compliance_boundary is NEVER taken from the client; the route
// reads it from the current approved row server-side per spec §6.
//
// Codex SD-2 plan-only review tighteners (all five applied):
//   #1 Audit failed agent attempts — every run produces an audit_log
//      row, including timeouts/parse_errors/validation_errors, with
//      draft_row_id null and result_hash null when no valid markdown
//      exists. No blind spots.
//   #2 Server rejects the SD-1 seed placeholder string for any of
//      the seven editable inputs. Client UI blanks placeholders too,
//      but server-side validation is the real guard.
//   #3 The /strategy-admin server page renders a forbidden view for
//      non-admins; this route just enforces the role with a real 403
//      response status.
//   #4 Total request body cap of 30,000 chars across the seven
//      mutable fields, in addition to the per-field 4000-char cap.
//   #5 (UI concern, not this route)
//
// All Strategy Dev correlation IDs are threaded as a SINGLE fresh
// randomUUID across the agent run, the draft row's
// agent_correlation_id, the audit row's args.correlation_id, the
// audit row's result_hash, and the response payload — single source
// for support/forensic queries.

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { sha16 } from "@/lib/hashes";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import {
  runStrategyDevAgent,
  STRATEGY_DEV_INPUT_CAP,
} from "@/lib/strategy-dev-agent";
import {
  getCurrentApprovedVersion,
  insertStrategyDraft,
} from "@/lib/strategy-versions-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Codex SD-2 tightener #4: total body cap.
const TOTAL_INPUT_MAX = 30_000;

// Codex SD-2 tightener #2: literal seed placeholder from the v0.1
// migration. Any input field equal to this exact string after trim
// is rejected — it's not real capability content; the SD-1 seed
// stamped it because we didn't preserve original inputs.
const SEED_PLACEHOLDER =
  "(seeded from Plan extract -- original inputs not preserved)";

const INPUT_FIELDS = [
  "certifications",
  "locations",
  "capabilities",
  "tech_stack_and_tools",
  "pricing_including_surge",
  "recruiting_ability",
  "goals_and_expectations",
] as const;

type InputField = (typeof INPUT_FIELDS)[number];

interface ParsedInputs {
  certifications: string | null;
  locations: string | null;
  capabilities: string | null;
  tech_stack_and_tools: string | null;
  pricing_including_surge: string | null;
  recruiting_ability: string | null;
  goals_and_expectations: string | null;
}

type InputParseResult =
  | { ok: true; inputs: ParsedInputs; totalChars: number }
  | { ok: false; status: number; body: { error: string; field?: InputField } };

function parseInputs(body: Record<string, unknown>): InputParseResult {
  const inputs: ParsedInputs = {
    certifications: null,
    locations: null,
    capabilities: null,
    tech_stack_and_tools: null,
    pricing_including_surge: null,
    recruiting_ability: null,
    goals_and_expectations: null,
  };
  let totalChars = 0;

  for (const field of INPUT_FIELDS) {
    const raw = body[field];
    if (raw === undefined || raw === null || raw === "") {
      // Empty / missing is fine — the agent emits "to be defined".
      continue;
    }
    if (typeof raw !== "string") {
      return {
        ok: false,
        status: 400,
        body: { error: `${field} must be a string`, field },
      };
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    if (trimmed.length > STRATEGY_DEV_INPUT_CAP) {
      return {
        ok: false,
        status: 400,
        body: {
          error: `${field} exceeds the per-field cap of ${STRATEGY_DEV_INPUT_CAP} chars`,
          field,
        },
      };
    }
    if (trimmed === SEED_PLACEHOLDER) {
      return {
        ok: false,
        status: 400,
        body: {
          error: "seed placeholder is not valid input — replace with real content",
          field,
        },
      };
    }
    inputs[field] = trimmed;
    totalChars += trimmed.length;
  }

  if (totalChars > TOTAL_INPUT_MAX) {
    return {
      ok: false,
      status: 400,
      body: {
        error: `total input size ${totalChars} exceeds the cap of ${TOTAL_INPUT_MAX} chars`,
      },
    };
  }

  return { ok: true, inputs, totalChars };
}

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isStrategyAdmin(persona)) {
    return NextResponse.json(
      { error: "admin role required" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parse = parseInputs(body as Record<string, unknown>);
  if (!parse.ok) {
    return NextResponse.json(parse.body, { status: parse.status });
  }
  const { inputs, totalChars } = parse;

  // Compliance boundary is server-sourced from the current approved
  // row. Spec §6 — immutable through this surface.
  let priorApproved;
  try {
    priorApproved = await getCurrentApprovedVersion();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error(
      `[strategy_admin_draft] correlation_id=${correlationId} approved-row read failed:`,
      msg
    );
    return NextResponse.json(
      { error: `current approved strategy_versions row read failed: ${msg}` },
      { status: 500 }
    );
  }
  if (!priorApproved) {
    // Should never happen post-SD-1: the v0.1 seed guarantees one.
    return NextResponse.json(
      {
        error:
          "no canonical strategy version exists; the system requires a v0.1 seed before drafts can be submitted",
      },
      { status: 500 }
    );
  }
  const complianceBoundary = priorApproved.input_compliance_boundary;

  // Run the Strategy Dev Agent (the dormant export from SD-1).
  const agentRun = await runStrategyDevAgent({
    certifications: inputs.certifications,
    locations: inputs.locations,
    capabilities: inputs.capabilities,
    tech_stack_and_tools: inputs.tech_stack_and_tools,
    pricing_including_surge: inputs.pricing_including_surge,
    recruiting_ability: inputs.recruiting_ability,
    goals_and_expectations: inputs.goals_and_expectations,
    compliance_boundary: complianceBoundary,
  });

  const renderedMarkdown = agentRun.rendered_markdown;
  const resultHash =
    agentRun.status === "ok" && renderedMarkdown ? sha16(renderedMarkdown) : null;
  const renderedLength = renderedMarkdown ? renderedMarkdown.length : 0;

  // Codex SD-2 tightener #1: audit EVERY run, even failures, with
  // best-effort writes that never block the response. draft_row_id
  // and result_hash are null on failure.
  let draftId: string | null = null;
  let draftInsertStatus: "skipped" | "ok" | "error" = "skipped";
  let draftInsertError: string | null = null;

  if (agentRun.status === "ok" && renderedMarkdown && resultHash) {
    try {
      const inserted = await insertStrategyDraft({
        authorPersonaId: persona,
        agentCorrelationId: correlationId,
        renderedMarkdown,
        inputs,
        complianceBoundary,
      });
      draftId = inserted.id;
      draftInsertStatus = "ok";
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(
        `[strategy_admin_draft] correlation_id=${correlationId} draft insert failed:`,
        msg
      );
      draftInsertStatus = "error";
      draftInsertError = msg.length > 240 ? msg.slice(0, 240) + "…" : msg;
    }
  }

  console.log(
    `[strategy_admin_draft] correlation_id=${correlationId} ` +
    `persona=${persona} agent_status=${agentRun.status} ` +
    `validation_reason=${agentRun.validation_reason ?? "null"} ` +
    `rendered_length=${renderedLength} ` +
    `result_hash=${resultHash ?? "null"} ` +
    `draft_id=${draftId ?? "null"} ` +
    `draft_insert_status=${draftInsertStatus} ` +
    `total_input_chars=${totalChars} ` +
    `prior_approved_version_id=${priorApproved.id} ` +
    `tokens_in=${agentRun.tokens_in} tokens_out=${agentRun.tokens_out} ` +
    `cache_read=${agentRun.cache_read_tokens} ` +
    `cache_create=${agentRun.cache_create_tokens} ` +
    `duration_ms=${agentRun.duration_ms}`
  );

  // Audit row — best effort. Codex SD-2 tightener #1: every run is
  // audited, including failures. result_hash is null when no valid
  // markdown exists; draft_row_id is null when the draft wasn't
  // created.
  const supa = getServiceClient();
  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "strategy_dev_agent",
      tool: "generate_strategy_draft",
      args: {
        correlation_id: correlationId,
        author_persona_id: persona,
        agent_status: agentRun.status,
        validation_reason: agentRun.validation_reason ?? null,
        draft_row_id: draftId,
        draft_insert_status: draftInsertStatus,
        draft_insert_error: draftInsertError,
        prior_approved_version_id: priorApproved.id,
        prior_approved_version_number: priorApproved.version_number,
        rendered_markdown_length: renderedLength,
        total_input_chars: totalChars,
        agent_duration_ms: agentRun.duration_ms,
        agent_tokens_in: agentRun.tokens_in,
        agent_tokens_out: agentRun.tokens_out,
        agent_cache_read_tokens: agentRun.cache_read_tokens,
        agent_cache_create_tokens: agentRun.cache_create_tokens,
      },
      result_hash: resultHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn(
        `[strategy_admin_draft] correlation_id=${correlationId} audit_log insert returned error:`,
        auditError.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[strategy_admin_draft] correlation_id=${correlationId} audit_log insert threw:`,
      msg
    );
  }

  // Map agent / persistence status to a route response.
  if (agentRun.status !== "ok" || !renderedMarkdown || !resultHash) {
    return NextResponse.json(
      {
        error: `strategy dev agent failed (${agentRun.status})`,
        validation_reason: agentRun.validation_reason ?? null,
        correlation_id: correlationId,
      },
      { status: 500 }
    );
  }
  if (draftInsertStatus !== "ok" || !draftId) {
    return NextResponse.json(
      {
        error: "strategy dev agent succeeded but draft insert failed; please retry",
        correlation_id: correlationId,
        draft_insert_error: draftInsertError,
      },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    draft_id: draftId,
    rendered_markdown_length: renderedLength,
    result_hash: resultHash,
    agent: {
      status: agentRun.status,
      duration_ms: agentRun.duration_ms,
      tokens_in: agentRun.tokens_in,
      tokens_out: agentRun.tokens_out,
      cache_read_tokens: agentRun.cache_read_tokens,
      cache_create_tokens: agentRun.cache_create_tokens,
    },
  });
}
