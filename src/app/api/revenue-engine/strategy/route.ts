// GET /api/revenue-engine/strategy
// Returns the Strategy.md content (5 named sections from the Plan
// file, verbatim). Auth-gated by B4b session.
//
// Reads Strategic_Revenue_Engine_Plan.md from disk. The file is
// included in the serverless bundle via outputFileTracingIncludes
// in next.config.ts. Fails loudly (500) if any required section is
// missing — Codex tightener — rather than rendering an incomplete
// Strategy.md silently.

import { NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { getStrategyMarkdown } from "@/lib/strategy-md";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getSessionPersona();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const markdown = await getStrategyMarkdown();
    return NextResponse.json({ markdown });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[revenue-engine/strategy] error:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
