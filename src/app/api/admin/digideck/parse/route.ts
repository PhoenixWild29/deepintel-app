import { NextRequest, NextResponse } from "next/server";
import { ingestDigideckAlert, DigideckParseError } from "@/lib/digideck-parser";
import { requireCronSecret } from "@/lib/request-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Text-in only. This endpoint does not connect to, poll, or configure a mailbox.
export async function POST(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;
  const contentType = req.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? String((await req.json().catch(() => ({})))?.body ?? "")
    : await req.text();
  try {
    const result = await ingestDigideckAlert(body);
    return NextResponse.json(result, { status: result.inserted ? 201 : 200 });
  } catch (error: unknown) {
    if (error instanceof DigideckParseError) return NextResponse.json({ error: error.message }, { status: 400 });
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
