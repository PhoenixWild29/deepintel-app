import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { reviewAmbushSignal } from "@/lib/ambush-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isStrategyAdmin(persona)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "id must be a UUID" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const action = body?.action;
  if (action !== "confirm" && action !== "dismiss") {
    return NextResponse.json(
      { error: "action must be 'confirm' or 'dismiss'" },
      { status: 400 }
    );
  }

  try {
    const flipped = await reviewAmbushSignal(id, action, persona);
    if (!flipped) {
      return NextResponse.json(
        { error: "signal is not pending; nothing to review" },
        { status: 409 }
      );
    }
    return NextResponse.json({
      ok: true,
      review_state: action === "confirm" ? "confirmed" : "dismissed",
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[ambush/signals/id] POST:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
