// POST /api/knowledge-admin/ingest
//
// Path B per Spec_Order_4 §2.2 — admin-curated markdown ingest for
// the knowledge_items corpus. The admin (typically Sam, running the
// CoE) submits terminology definitions, case studies, deal histories,
// and other reference content.
//
// Auth + role: getSessionPersona() -> 401; isStrategyAdmin(persona)
// -> 403. The role gate matches Strategy Admin's posture per Spec
// §2.4 (knowledge ingest "lives behind the same role gate as
// Strategy Admin").
//
// Body: { source_kind, title, body_markdown, source_url?,
//         internal_doc_tag? }
//
// Verification status: rows ingested through this path land as
// 'reviewed' (not 'unverified') — admin-curated content is the
// counterpart to PR Newswire mirror's unverified default. Canonical
// still requires explicit acknowledgment via the acknowledge route.
//
// Audit: every successful or failed ingest writes one audit_log row,
// agent_id="knowledge_base", tool="ingest_corpus", with PII-safe
// hashing of source-tag and title length only — never the full
// body in args.

import { randomUUID, createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { insertKnowledgeItem } from "@/lib/knowledge-items-store";
import type { KnowledgeSourceKind, PersonaId } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SOURCE_KINDS: ReadonlySet<KnowledgeSourceKind> = new Set([
  "press_release",
  "deal_history",
  "terminology",
  "case_study",
  "internal_reference",
]);

const TITLE_MAX = 280;
const BODY_MAX = 30_000;
const URL_MAX = 2000;
const TAG_MAX = 120;

function hashStr(s: string): string {
  return createHash("sha256").update(s).digest("hex").slice(0, 16);
}

interface AuditCtx {
  correlationId: string;
  persona: PersonaId | null;
  sourceKind: string | null;
  titleHash: string | null;
  bodyLength: number;
  outcome: string;
  insertedId: string | null;
}

async function writeAudit(ctx: AuditCtx, errorDetail: string | null): Promise<void> {
  const supa = getServiceClient();
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "knowledge_base",
      tool: "ingest_corpus",
      args: {
        correlation_id: ctx.correlationId,
        author_persona_id: ctx.persona,
        source_kind: ctx.sourceKind,
        title_hash: ctx.titleHash,
        body_length: ctx.bodyLength,
        outcome: ctx.outcome,
        inserted_id: ctx.insertedId,
        error_detail: errorDetail,
      },
      result_hash: ctx.insertedId,
      security_flags: [],
    });
    if (error) {
      console.warn(
        `[knowledge_ingest] correlation_id=${ctx.correlationId} audit insert returned error:`,
        error.message
      );
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[knowledge_ingest] correlation_id=${ctx.correlationId} audit insert threw:`,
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
    sourceKind: null,
    titleHash: null,
    bodyLength: 0,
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
  const sourceKindRaw = body?.source_kind;
  const titleRaw = body?.title;
  const bodyMarkdownRaw = body?.body_markdown;
  const sourceUrlRaw = body?.source_url;
  const internalDocTagRaw = body?.internal_doc_tag;

  if (typeof sourceKindRaw !== "string" || !SOURCE_KINDS.has(sourceKindRaw as KnowledgeSourceKind)) {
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

  if (typeof titleRaw !== "string") {
    audit.outcome = "bad_title";
    await writeAudit(audit, "not a string");
    return NextResponse.json({ error: "title must be a string" }, { status: 400 });
  }
  const title = titleRaw.trim();
  if (title.length === 0) {
    audit.outcome = "bad_title";
    await writeAudit(audit, "empty");
    return NextResponse.json({ error: "title must be non-empty" }, { status: 400 });
  }
  if (title.length > TITLE_MAX) {
    audit.outcome = "bad_title";
    await writeAudit(audit, `length ${title.length}`);
    return NextResponse.json(
      { error: `title exceeds ${TITLE_MAX} chars` },
      { status: 400 }
    );
  }
  audit.titleHash = hashStr(title);

  if (typeof bodyMarkdownRaw !== "string") {
    audit.outcome = "bad_body";
    await writeAudit(audit, "not a string");
    return NextResponse.json(
      { error: "body_markdown must be a string" },
      { status: 400 }
    );
  }
  const bodyMarkdown = bodyMarkdownRaw.trim();
  if (bodyMarkdown.length === 0) {
    audit.outcome = "bad_body";
    await writeAudit(audit, "empty");
    return NextResponse.json(
      { error: "body_markdown must be non-empty" },
      { status: 400 }
    );
  }
  if (bodyMarkdown.length > BODY_MAX) {
    audit.outcome = "bad_body";
    await writeAudit(audit, `length ${bodyMarkdown.length}`);
    return NextResponse.json(
      { error: `body_markdown exceeds ${BODY_MAX} chars` },
      { status: 400 }
    );
  }
  audit.bodyLength = bodyMarkdown.length;

  let sourceUrl: string | null = null;
  if (sourceUrlRaw !== undefined && sourceUrlRaw !== null && sourceUrlRaw !== "") {
    if (typeof sourceUrlRaw !== "string") {
      audit.outcome = "bad_source_url";
      await writeAudit(audit, "not a string");
      return NextResponse.json(
        { error: "source_url must be a string" },
        { status: 400 }
      );
    }
    const trimmed = sourceUrlRaw.trim();
    if (trimmed.length > URL_MAX) {
      audit.outcome = "bad_source_url";
      await writeAudit(audit, `length ${trimmed.length}`);
      return NextResponse.json(
        { error: `source_url exceeds ${URL_MAX} chars` },
        { status: 400 }
      );
    }
    if (trimmed.length > 0) {
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        audit.outcome = "bad_source_url";
        await writeAudit(audit, "invalid URL");
        return NextResponse.json(
          { error: "source_url must be a valid http(s) URL" },
          { status: 400 }
        );
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        audit.outcome = "bad_source_url";
        await writeAudit(audit, `protocol=${parsed.protocol}`);
        return NextResponse.json(
          { error: "source_url must be a valid http(s) URL" },
          { status: 400 }
        );
      }
      sourceUrl = trimmed;
    }
  }

  let internalDocTag: string | null = null;
  if (
    internalDocTagRaw !== undefined &&
    internalDocTagRaw !== null &&
    internalDocTagRaw !== ""
  ) {
    if (typeof internalDocTagRaw !== "string") {
      audit.outcome = "bad_doc_tag";
      await writeAudit(audit, "not a string");
      return NextResponse.json(
        { error: "internal_doc_tag must be a string" },
        { status: 400 }
      );
    }
    const trimmed = internalDocTagRaw.trim();
    if (trimmed.length > TAG_MAX) {
      audit.outcome = "bad_doc_tag";
      await writeAudit(audit, `length ${trimmed.length}`);
      return NextResponse.json(
        { error: `internal_doc_tag exceeds ${TAG_MAX} chars` },
        { status: 400 }
      );
    }
    if (trimmed.length > 0) internalDocTag = trimmed;
  }

  let inserted: { id: string };
  try {
    inserted = await insertKnowledgeItem({
      source_kind: sourceKindRaw as KnowledgeSourceKind,
      title,
      body_markdown: bodyMarkdown,
      source_url: sourceUrl,
      internal_doc_tag: internalDocTag,
      author_persona_id: persona,
      // Admin-curated content is reviewed by definition. Canonical
      // still requires explicit acknowledgment per Spec §2.2.
      verification_status: "reviewed",
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    audit.outcome = "insert_error";
    await writeAudit(audit, msg);
    console.error(
      `[knowledge_ingest] correlation_id=${correlationId} insert failed:`,
      msg
    );
    return NextResponse.json(
      { error: "ingest failed", detail: msg, correlation_id: correlationId },
      { status: 500 }
    );
  }

  audit.outcome = "ok";
  audit.insertedId = inserted.id;
  await writeAudit(audit, null);

  console.log(
    `[knowledge_ingest] correlation_id=${correlationId} persona=${persona} ` +
    `source_kind=${sourceKindRaw} inserted_id=${inserted.id} body_length=${bodyMarkdown.length}`
  );

  return NextResponse.json({
    ok: true,
    correlation_id: correlationId,
    inserted_id: inserted.id,
    verification_status: "reviewed",
  });
}
