// POST /api/knowledge-admin/promote
//
// Path C per Spec_Order_4 §2.2 — promote an existing items row to
// the knowledge_items corpus. Useful when an admin sees a
// load-bearing news item in the feed that the chatbot should be
// able to cite later (e.g. a major sponsorship announcement).
//
// Body: { source_item_id, source_kind, title?, body_markdown? }
// The admin may override title + body_markdown before promotion; if
// omitted, the items row's headline + raw_summary are used. Either
// way the corpus row gets source_item_id stamped so the backlink
// to the original signal is preserved for forensics.
//
// Verification status lands as 'reviewed' (same as admin ingest)
// because promotion is an intentional admin action.
//
// Audit: agent_id="knowledge_base", tool="promote_to_corpus".

import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { promoteItemToCorpus } from "@/lib/knowledge-items-store";
import type { KnowledgeSourceKind, PersonaId } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SOURCE_KINDS: ReadonlySet<KnowledgeSourceKind> = new Set([
  "press_release",
  "deal_history",
  "terminology",
  "case_study",
  "internal_reference",
]);

const TITLE_MAX = 280;
const BODY_MAX = 30_000;

interface AuditCtx {
  correlationId: string;
  persona: PersonaId | null;
  sourceItemId: string | null;
  sourceKind: string | null;
  outcome: string;
  insertedId: string | null;
}

async function writeAudit(ctx: AuditCtx, errorDetail: string | null): Promise<void> {
  const supa = getServiceClient();
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "knowledge_base",
      tool: "promote_to_corpus",
      args: {
        correlation_id: ctx.correlationId,
        promoter_persona_id: ctx.persona,
        source_item_id: ctx.sourceItemId,
        source_kind: ctx.sourceKind,
        outcome: ctx.outcome,
        inserted_id: ctx.insertedId,
        error_detail: errorDetail,
      },
      result_hash: ctx.insertedId,
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[knowledge_promote] correlation_id=${ctx.correlationId} audit insert returned error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[knowledge_promote] correlation_id=${ctx.correlationId} audit insert threw:`,
      msg
    );
  }
}

export async function POST(req: NextRequest) {
  const correlationId = randomUUID();

  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const audit: AuditCtx = {
    correlationId,
    persona,
    sourceItemId: null,
    sourceKind: null,
    outcome: "not_admin",
    insertedId: null,
  };

  if (!isStrategyAdmin(persona)) {
    await writeAudit(audit, null);
    return NextResponse.json(
      { error: "admin role required" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const sourceItemIdRaw = body?.source_item_id;
  const sourceKindRaw = body?.source_kind;
  const titleOverrideRaw = body?.title;
  const bodyOverrideRaw = body?.body_markdown;

  if (typeof sourceItemIdRaw !== "string" || !UUID_RE.test(sourceItemIdRaw)) {
    audit.outcome = "bad_source_item_id";
    await writeAudit(audit, null);
    return NextResponse.json(
      { error: "source_item_id must be a UUID" },
      { status: 400 }
    );
  }
  audit.sourceItemId = sourceItemIdRaw;

  if (
    typeof sourceKindRaw !== "string" ||
    !SOURCE_KINDS.has(sourceKindRaw as KnowledgeSourceKind)
  ) {
    audit.outcome = "bad_source_kind";
    await writeAudit(audit, `value=${String(sourceKindRaw)}`);
    return NextResponse.json(
      {
        error:
          "source_kind must be one of: press_release, deal_history, terminology, case_study, internal_reference",
      },
      { status: 400 }
    );
  }
  audit.sourceKind = sourceKindRaw;

  // Fetch the items row to default title/body when the admin didn't
  // override. Also catches the "item doesn't exist" case before we
  // hit the FK constraint.
  const supa = getServiceClient();
  const { data: itemRow, error: itemErr } = await supa
    .from("items")
    .select("id, headline, raw_summary")
    .eq("id", sourceItemIdRaw)
    .maybeSingle();
  if (itemErr) {
    audit.outcome = "item_read_error";
    await writeAudit(audit, itemErr.message);
    return NextResponse.json(
      { error: `item read failed: ${itemErr.message}` },
      { status: 500 }
    );
  }
  if (!itemRow) {
    audit.outcome = "item_not_found";
    await writeAudit(audit, null);
    return NextResponse.json(
      { error: "source_item_id not found" },
      { status: 404 }
    );
  }
  const row = itemRow as { id: string; headline: string; raw_summary: string };

  // Apply overrides; fall back to the items row's headline + summary.
  let title: string;
  if (typeof titleOverrideRaw === "string" && titleOverrideRaw.trim().length > 0) {
    title = titleOverrideRaw.trim();
  } else {
    title = (row.headline || "").trim();
  }
  if (title.length === 0) {
    audit.outcome = "bad_title";
    await writeAudit(audit, "empty after override + fallback");
    return NextResponse.json(
      { error: "title is empty even after override + items.headline fallback" },
      { status: 400 }
    );
  }
  if (title.length > TITLE_MAX) {
    audit.outcome = "bad_title";
    await writeAudit(audit, `length ${title.length}`);
    return NextResponse.json(
      { error: `title exceeds ${TITLE_MAX} chars` },
      { status: 400 }
    );
  }

  let bodyMarkdown: string;
  if (typeof bodyOverrideRaw === "string" && bodyOverrideRaw.trim().length > 0) {
    bodyMarkdown = bodyOverrideRaw.trim();
  } else {
    bodyMarkdown = (row.raw_summary || "").trim();
  }
  if (bodyMarkdown.length === 0) {
    // raw_summary can be empty for some sources; fall back to title
    // so the row satisfies body-nonempty CHECK. Admins can edit later.
    bodyMarkdown = title;
  }
  if (bodyMarkdown.length > BODY_MAX) {
    audit.outcome = "bad_body";
    await writeAudit(audit, `length ${bodyMarkdown.length}`);
    return NextResponse.json(
      { error: `body_markdown exceeds ${BODY_MAX} chars` },
      { status: 400 }
    );
  }

  let inserted: { id: string };
  try {
    inserted = await promoteItemToCorpus({
      source_item_id: row.id,
      source_kind: sourceKindRaw as KnowledgeSourceKind,
      title,
      body_markdown: bodyMarkdown,
      promoter_persona_id: persona,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    audit.outcome = "insert_error";
    await writeAudit(audit, msg);
    console.error(
      `[knowledge_promote] correlation_id=${correlationId} insert failed:`,
      msg
    );
    return NextResponse.json(
      { error: "promote failed", detail: msg, correlation_id: correlationId },
      { status: 500 }
    );
  }

  audit.outcome = "ok";
  audit.insertedId = inserted.id;
  await writeAudit(audit, null);

  console.log(
    `[knowledge_promote] correlation_id=${correlationId} persona=${persona} ` +
    `source_item_id=${row.id} inserted_id=${inserted.id}`
  );

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    inserted_id: inserted.id,
    verification_status: "reviewed",
  });
}
