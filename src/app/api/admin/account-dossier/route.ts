import { NextRequest } from "next/server";
import { generateAccountDossier } from "@/lib/account-dossier-export";
import { requireCronSecret } from "@/lib/request-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;

  try {
    const dossier = await generateAccountDossier();
    return new Response(dossier.markdown, {
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${dossier.fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error: unknown) {
    return Response.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
