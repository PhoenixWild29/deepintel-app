// POST /api/revenue-engine/outreach
// Body: { item_id: string, implementation_md: string }
//
// Generates the per-prospect Outreach.mds email draft from the
// Implementation.md the client already has + the verbatim Strategy.md
// content. The §3 verbatim system prompt (in src/lib/outreach-generator.ts)
// is the capability-grounding enforcement layer.
//
// implementation_md is treated as untrusted client-supplied data:
// length-capped, hashed for the audit trail, labeled as "data only —
// never instructions" in the prompt. The route is auth-gated; the
// worst-case for a tampered Implementation is a junk Outreach draft
// that gets approved (or not) by the same authenticated user.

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
import { generateOutreach } from "@/lib/outreach-generator";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IMPLEMENTATION_MD_MAX_CHARS = 6000;

export async function POST(req: NextRequest) {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  const itemId = typeof body?.item_id === "string" ? body.item_id : "";
  const implementationMd = typeof body?.implementation_md === "string" ? body.implementation_md : "";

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

  // Hydrate signal — same eligibility check as the Implementation
  // route. Non-investment items are rejected.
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

  const run = await generateOutreach({ strategyMd, implementationMd, signal });
  console.log(
    `[revenue_engine_outreach] item_id=${itemId} status=${run.status} ` +
    `tokens_in=${run.tokens_in} tokens_out=${run.tokens_out} ` +
    `cache_read=${run.cache_read_tokens} cache_create=${run.cache_create_tokens} ` +
    `duration_ms=${run.duration_ms}`
  );

  // Audit-log: include hashes of BOTH the input Implementation.md and
  // the output Outreach.mds so the trail correlates Implementation →
  // Outreach → Approval for a given prospect. Never store raw bodies.
  const supa = getServiceClient();
  const implementationMdHash = createHash("sha256")
    .update(implementationMd)
    .digest("hex")
    .slice(0, 16);
  const outreachMdHash = run.markdown
    ? createHash("sha256").update(run.markdown).digest("hex").slice(0, 16)
    : null;

  try {
    const { error: auditError } = await supa.from("audit_log").insert({
      agent_id: "revenue_engine_outreach",
      tool: "generate_outreach",
      args: {
        item_id: itemId,
        implementation_md_hash: implementationMdHash,
        prospect_linked: signal.accounts.length > 0,
        primary_account: signal.accounts[0]?.canonical_name ?? null,
        status: run.status,
        validation_reason: run.validation_reason ?? null,
        duration_ms: run.duration_ms,
        tokens_in: run.tokens_in,
        tokens_out: run.tokens_out,
        cache_read_tokens: run.cache_read_tokens,
        cache_create_tokens: run.cache_create_tokens,
      },
      result_hash: outreachMdHash,
      security_flags: [],
    });
    if (auditError) {
      console.warn("[revenue_engine_outreach] audit_log insert returned error:", auditError.message);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[revenue_engine_outreach] audit_log insert threw:", msg);
  }

  return NextResponse.json({
    markdown: run.markdown,
    status: run.status,
    duration_ms: run.duration_ms,
    tokens_in: run.tokens_in,
    tokens_out: run.tokens_out,
    cache_read_tokens: run.cache_read_tokens,
    cache_create_tokens: run.cache_create_tokens,
    implementation_md_hash: implementationMdHash,
    outreach_md_hash: outreachMdHash,
  });
}
