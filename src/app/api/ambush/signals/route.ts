import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getAmbushCategories } from "@/lib/ambush-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const persona = await getSessionPersona();
  if (!persona) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const categories = await getAmbushCategories();
    return NextResponse.json({ categories });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[ambush/signals] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
