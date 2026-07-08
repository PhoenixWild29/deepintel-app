// /api/people-admin/review-queue/[id] - Order 6 P6-3.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const APPROVE_ACTIONS = new Set(["approve_person", "approve_edge", "approve_both"]);
const ALL_ACTIONS = new Set([
  "approve_person",
  "approve_edge",
  "approve_both",
  "reject",
  "needs_more_evidence",
]);
const RELATIONSHIP_KINDS = new Set([
  "worked_with",
  "reports_to",
  "former_colleague",
  "board_overlap",
  "advisor_to",
  "introduced_by",
  "public_event_overlap",
  "current_employee",
  "former_employee",
  "board_member",
  "advisor",
  "contractor",
  "agency_of_record_contact",
  "investor",
  "public_spokesperson",
  "decision_maker_for",
]);

function optionalUuid(body: Record<string, unknown>, key: string): string | null {
  const value = body[key];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    throw new Error(`${key} must be a UUID`);
  }
  return value;
}

function optionalText(body: Record<string, unknown>, key: string, max: number): string | null {
  const value = body[key];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") throw new Error(`${key} must be a string`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) throw new Error(`${key} is too long`);
  return trimmed;
}

function mapRpcError(e: unknown): { message: string; status: number } {
  const err = e as Error & { code?: string };
  const msg = err.message ?? String(e);
  let status = 500;
  if (err.code === "23505" || /duplicate key|unique/i.test(msg)) {
    status = 409;
  } else if (err.code === "P0002" || /not pending or does not exist/i.test(msg)) {
    status = 409;
  } else if (err.code === "23503" || /missing or soft-deleted|is missing/i.test(msg)) {
    status = 400;
  } else if (
    err.code === "22023" ||
    err.code === "23514" ||
    /requires|unsupported|invalid|violates|check constraint|must be a UUID|must be a string|too long/i.test(msg)
  ) {
    status = 400;
  }
  return { message: msg, status };
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = body.action;
  if (typeof action !== "string" || !ALL_ACTIONS.has(action)) {
    return NextResponse.json(
      { error: "action must be approve_person, approve_edge, approve_both, reject, or needs_more_evidence" },
      { status: 400 }
    );
  }

  try {
    const supa = getServiceClient();

    if (action === "reject") {
      const reason = optionalText(body, "reason", 500);
      const { data, error } = await supa.rpc("admin_reject_relationship_review_row", {
        p_queue_id: id,
        p_reviewer_persona_id: persona,
        p_reason: reason,
      });
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      if (data !== true) {
        return NextResponse.json(
          { error: "row is not pending; nothing to reject" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "needs_more_evidence") {
      const reason = optionalText(body, "reason", 500);
      const { data, error } = await supa.rpc("admin_relationship_review_needs_more_evidence", {
        p_queue_id: id,
        p_reviewer_persona_id: persona,
        p_reason: reason,
      });
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      if (data !== true) {
        return NextResponse.json(
          { error: "row is not pending; nothing to update" },
          { status: 409 }
        );
      }
      return NextResponse.json({ ok: true });
    }

    if (!APPROVE_ACTIONS.has(action)) {
      return NextResponse.json({ error: "invalid approve action" }, { status: 400 });
    }

    const relationshipKind = optionalText(body, "relationship_kind", 80);
    if (relationshipKind !== null && !RELATIONSHIP_KINDS.has(relationshipKind)) {
      return NextResponse.json({ error: "relationship_kind is not supported" }, { status: 400 });
    }

    const { data, error } = await supa.rpc("admin_approve_relationship_review_row", {
      p_queue_id: id,
      p_reviewer_persona_id: persona,
      p_action: action,
      p_override_person_id: optionalUuid(body, "person_id"),
      p_override_account_id: optionalUuid(body, "account_id"),
      p_override_full_name: optionalText(body, "full_name", 160),
      p_override_title: optionalText(body, "title", 160),
      p_override_public_profile_url: optionalText(body, "public_profile_url", 500),
      p_override_relationship_kind: relationshipKind,
      p_override_subject_person_id: optionalUuid(body, "subject_person_id"),
      p_override_object_person_id: optionalUuid(body, "object_person_id"),
      p_override_object_account_id: optionalUuid(body, "object_account_id"),
      p_override_object_brand_id: optionalUuid(body, "object_brand_id"),
      p_override_object_property_id: optionalUuid(body, "object_property_id"),
    });
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    return NextResponse.json({ ok: true, result: data ?? null });
  } catch (e: unknown) {
    const mapped = mapRpcError(e);
    console.warn("[people-admin/review-queue/id] POST:", mapped.message);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
