// /api/entity-admin/activations/[id] - confirm/reject activation signals.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ActivationRow = {
  id: string;
  brand_id: string;
  property_id: string;
  sponsorship_id: string | null;
  source_item_id: string | null;
  source_url: string;
  asset_kind: string;
  status: string;
};

type SponsorshipRow = {
  id: string;
  brand_id: string;
  property_id: string;
};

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

async function writeAudit(
  input: {
    action: "confirm" | "reject";
    row: ActivationRow;
    reviewerPersonaId: string;
    attachedSponsorshipId: string | null;
    reason: string | null;
  },
  supa: ReturnType<typeof getServiceClient>
) {
  const { error } = await supa.from("audit_log").insert({
    agent_id: "entity_admin",
    tool: "activation_signal_review",
    args: {
      action: input.action,
      activation_signal_id: input.row.id,
      reviewer_persona_id: input.reviewerPersonaId,
      brand_id: input.row.brand_id,
      property_id: input.row.property_id,
      prior_sponsorship_id: input.row.sponsorship_id,
      attached_sponsorship_id: input.attachedSponsorshipId,
      source_item_id: input.row.source_item_id,
      source_url: input.row.source_url,
      asset_kind: input.row.asset_kind,
      reason: input.reason,
    },
    security_flags: [],
  });
  if (error) console.warn("[entity-admin/activations/id] audit:", error.message);
}

function mapError(e: unknown): { message: string; status: number } {
  const err = e as Error & { code?: string };
  const msg = err.message ?? String(e);
  let status = 500;
  if (err.code === "23503" || /missing or soft-deleted|does not exist/i.test(msg)) {
    status = 400;
  } else if (
    err.code === "22023" ||
    err.code === "23514" ||
    /must be a UUID|must be a string|too long|does not match|invalid|requires|check constraint/i.test(msg)
  ) {
    status = 400;
  } else if (err.code === "23505" || /duplicate key|unique/i.test(msg)) {
    status = 409;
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
  if (action !== "confirm" && action !== "reject") {
    return NextResponse.json(
      { error: "action must be 'confirm' or 'reject'" },
      { status: 400 }
    );
  }

  try {
    const supa = getServiceClient();
    const { data: rowData, error: rowError } = await supa
      .from("activation_signals")
      .select("id, brand_id, property_id, sponsorship_id, source_item_id, source_url, asset_kind, status")
      .eq("id", id)
      .eq("is_deleted", false)
      .maybeSingle();
    if (rowError) throw Object.assign(new Error(rowError.message), { code: rowError.code });
    const row = rowData as ActivationRow | null;
    if (!row) return NextResponse.json({ error: "activation signal not found" }, { status: 404 });
    if (row.status !== "review_pending") {
      return NextResponse.json({ error: "activation signal is not pending" }, { status: 409 });
    }

    const reviewedAt = new Date().toISOString();
    const reason = optionalText(body, "reason", 500);

    if (action === "reject") {
      const { data, error } = await supa
        .from("activation_signals")
        .update({
          status: "rejected",
          reviewed_by_persona_id: persona,
          reviewed_at: reviewedAt,
        })
        .eq("id", id)
        .eq("status", "review_pending")
        .eq("is_deleted", false)
        .select("*")
        .maybeSingle();
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      if (!data) {
        return NextResponse.json({ error: "activation signal is not pending" }, { status: 409 });
      }
      await writeAudit(
        { action: "reject", row, reviewerPersonaId: persona, attachedSponsorshipId: null, reason },
        supa
      );
      return NextResponse.json({ ok: true, entry: data });
    }

    const sponsorshipId = optionalUuid(body, "sponsorship_id");
    let attached: SponsorshipRow | null = null;
    if (sponsorshipId) {
      const { data, error } = await supa
        .from("sponsorships")
        .select("id, brand_id, property_id")
        .eq("id", sponsorshipId)
        .eq("is_deleted", false)
        .maybeSingle();
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      attached = data as SponsorshipRow | null;
      if (!attached) {
        return NextResponse.json({ error: "sponsorship_id does not exist" }, { status: 400 });
      }
      if (attached.brand_id !== row.brand_id || attached.property_id !== row.property_id) {
        return NextResponse.json(
          { error: "sponsorship_id does not match activation brand/property" },
          { status: 400 }
        );
      }
    }

    const nextSponsorshipId = attached?.id ?? row.sponsorship_id;
    const { data, error } = await supa
      .from("activation_signals")
      .update({
        status: "confirmed",
        sponsorship_id: nextSponsorshipId,
        reviewed_by_persona_id: persona,
        reviewed_at: reviewedAt,
      })
      .eq("id", id)
      .eq("status", "review_pending")
      .eq("is_deleted", false)
      .select("*")
      .maybeSingle();
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    if (!data) {
      return NextResponse.json({ error: "activation signal is not pending" }, { status: 409 });
    }

    await writeAudit(
      {
        action: "confirm",
        row,
        reviewerPersonaId: persona,
        attachedSponsorshipId: nextSponsorshipId,
        reason,
      },
      supa
    );
    return NextResponse.json({ ok: true, entry: data });
  } catch (e: unknown) {
    const mapped = mapError(e);
    console.warn("[entity-admin/activations/id] POST:", mapped.message);
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
}
