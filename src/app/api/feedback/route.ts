// POST /api/feedback
// Implicit + explicit feedback signals. Used by the Evaluator agent in v0.2.
//
// Body (all fields optional except item_id + action):
//   {
//     item_id: uuid,
//     action: 'open' | 'dismiss' | 'forward' | 'thumbs_up' | 'thumbs_down' | 'save',
//     note?: string,
//     owner_correct?: boolean,            // PR-7 owner-correctness signal
//     corrected_user_id?: PersonaId       // required iff owner_correct === false
//   }
//
// PR-7 wrong-owner flow:
//   - When owner_correct === false AND corrected_user_id is set, we
//     write a coherence-checked feedback row AND upsert one row per
//     linked account into owner_overrides via the atomic
//     record_owner_override() RPC. Future recommendations on items
//     linked to those accounts route to corrected_user_id.

import { NextRequest, NextResponse } from "next/server";
import { getServiceClient } from "@/lib/supabase";
import { getSessionPersona } from "@/lib/auth";
import type { PersonaId } from "@/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VALID_ACTIONS = new Set(["open", "dismiss", "forward", "thumbs_up", "thumbs_down", "save"]);
const VALID_PERSONAS: PersonaId[] = ["steve", "dave", "sarah", "jason"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest) {
  // B4b: derive user_id from the Supabase session's app_metadata, not
  // from the request body. The body's user_id field is ignored —
  // feedback is always attributed to the logged-in user.
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json().catch(() => ({}));
  if (!body.item_id || !VALID_ACTIONS.has(body.action)) {
    return NextResponse.json({ error: "invalid payload" }, { status: 400 });
  }
  if (typeof body.item_id !== "string" || !UUID_RE.test(body.item_id)) {
    return NextResponse.json({ error: "item_id must be a UUID" }, { status: 400 });
  }

  // Owner-correctness coherence (defense-in-depth alongside the DB
  // CHECK constraint added by 0011_owner_overrides.sql):
  //   - owner_correct === false  =>  corrected_user_id REQUIRED, must be a PersonaId
  //   - owner_correct === true   =>  corrected_user_id REJECTED
  //   - owner_correct undefined  =>  corrected_user_id REJECTED
  let ownerCorrect: boolean | null = null;
  let correctedUserId: PersonaId | null = null;
  if (body.owner_correct !== undefined) {
    if (typeof body.owner_correct !== "boolean") {
      return NextResponse.json({ error: "owner_correct must be boolean" }, { status: 400 });
    }
    ownerCorrect = body.owner_correct;
    if (body.owner_correct === false) {
      if (typeof body.corrected_user_id !== "string" || !VALID_PERSONAS.includes(body.corrected_user_id as PersonaId)) {
        return NextResponse.json(
          { error: "corrected_user_id required and must be a valid persona when owner_correct is false" },
          { status: 400 }
        );
      }
      correctedUserId = body.corrected_user_id as PersonaId;
    } else {
      // owner_correct === true: corrected_user_id must be absent.
      if (body.corrected_user_id !== undefined && body.corrected_user_id !== null) {
        return NextResponse.json(
          { error: "corrected_user_id must be omitted when owner_correct is true" },
          { status: 400 }
        );
      }
    }
  } else if (body.corrected_user_id !== undefined && body.corrected_user_id !== null) {
    return NextResponse.json(
      { error: "corrected_user_id requires owner_correct to be set" },
      { status: 400 }
    );
  }

  const supa = getServiceClient();
  const { error: feedbackErr } = await supa.from("feedback").insert({
    user_id: session,
    item_id: body.item_id,
    action: body.action,
    note: body.note || null,
    owner_correct: ownerCorrect,
    corrected_user_id: correctedUserId,
  });
  if (feedbackErr) {
    console.error("[feedback] insert error:", feedbackErr.message);
    return NextResponse.json({ error: feedbackErr.message }, { status: 500 });
  }

  // PR-7 override propagation. Only fires on a wrong-owner vote.
  let overridesWritten = 0;
  if (ownerCorrect === false && correctedUserId) {
    // Look up the item's linked accounts and the current
    // recommendation (recorded as audit context, not used for
    // routing).
    const [linksRes, recRes] = await Promise.all([
      supa
        .from("item_account_links")
        .select("account_id")
        .eq("item_id", body.item_id),
      supa
        .from("item_owner_recommendations")
        .select("recommended_user_id")
        .eq("item_id", body.item_id)
        .maybeSingle(),
    ]);
    const linkedAccountIds: string[] = ((linksRes.data as { account_id: string }[] | null) || []).map(
      (r) => r.account_id
    );
    const recommendedAtVoteTime =
      (recRes.data as { recommended_user_id: string | null } | null)?.recommended_user_id ?? null;

    for (const accountId of linkedAccountIds) {
      const { error: rpcErr } = await supa.rpc("record_owner_override", {
        p_account_id: accountId,
        p_recommended_user_id: recommendedAtVoteTime,
        p_corrected_user_id: correctedUserId,
      });
      if (rpcErr) {
        console.warn(`[feedback] record_owner_override(${accountId}) error:`, rpcErr.message);
        continue;
      }
      overridesWritten++;
    }
  }

  return NextResponse.json({ ok: true, overrides_written: overridesWritten });
}
