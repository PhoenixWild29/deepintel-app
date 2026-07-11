import { NextRequest } from "next/server";
import { requireCronSecret } from "@/lib/request-auth";
import { generateSalesIntelDigest } from "@/lib/sales-intel-digest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;

  try {
    const digest = await generateSalesIntelDigest("on_demand");
    return new Response(digest.markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${digest.fileName}"`,
        "X-Digest-Id": digest.id,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
