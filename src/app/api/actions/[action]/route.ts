import { NextRequest } from "next/server";
import { handleQuickAction } from "@/lib/action-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  return handleQuickAction(req, action);
}
