import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getAmbushLandscape } from "@/lib/ambush-landscape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// External token auth is deferred until the service-vs-embedded decision with Ty's team.
export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const category = req.nextUrl.searchParams.get("category")?.trim() || undefined;
  try {
    return NextResponse.json({ categories: await getAmbushLandscape(category) });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[ambush/landscape] GET:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
