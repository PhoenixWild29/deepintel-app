import { NextRequest, NextResponse } from "next/server";
import { captureSignalAssets } from "@/lib/ambush-asset-capture";
import { requireCronSecret } from "@/lib/request-auth";
import { getServiceClient } from "@/lib/supabase";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
type Detail = { signal_id: string; url: string; captured: number; status: "dry_run" | "ok" | "skipped" | "error" };
type Stats = { dry_run: boolean; eligible: number; processed: number; captured: number; errors: number; details: Detail[] };
function parseLimit(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(Math.max(Math.floor(value), 1), MAX_LIMIT)
    : DEFAULT_LIMIT;
}
async function auditRun(
  supa: ReturnType<typeof getServiceClient>,
  limit: number,
  stats: Stats
) {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "ambush_asset_backfill",
      tool: "backfill_ambush_assets",
      args: { limit, ...stats },
      security_flags: [],
    });
    if (error) console.warn("[admin/backfill/ambush-assets] audit:", error.message);
  } catch (error: unknown) {
    console.warn("[admin/backfill/ambush-assets] audit:", error instanceof Error ? error.message : String(error));
  }
}
export async function POST(req: NextRequest) {
  const unauthorized = requireCronSecret(req);
  if (unauthorized) return unauthorized;
  const body = await req.json().catch(() => ({}));
  const limit = parseLimit(body?.limit);
  const dryRun = body?.dry_run !== false;
  try {
    const supa = getServiceClient();
    const [signalResult, assetResult] = await Promise.all([
      supa
        .from("ambush_signals")
        .select("id, item:items!inner(url)")
        .not("source_item_id", "is", null)
        .order("created_at", { ascending: true }),
      supa.from("ambush_signal_assets").select("signal_id"),
    ]);
    if (signalResult.error) throw signalResult.error;
    if (assetResult.error) throw assetResult.error;
    const signals = (signalResult.data ?? []) as unknown as Array<{
      id: string; item: { url: string | null } | Array<{ url: string | null }> | null;
    }>;
    const withAssets = new Set(
      ((assetResult.data ?? []) as Array<{ signal_id: string }>).map((row) => row.signal_id)
    );
    const eligible = signals
      .filter((row) => !withAssets.has(row.id))
      .map((row) => ({
        signal_id: row.id,
        url: (Array.isArray(row.item) ? row.item[0] : row.item)?.url ?? null,
      }))
      .filter((row): row is { signal_id: string; url: string } => Boolean(row.url));
    const batch = eligible.slice(0, limit);
    const details: Detail[] = [];
    let captured = 0;
    let errors = 0;
    if (dryRun) {
      details.push(...batch.map((row) => ({ ...row, captured: 0, status: "dry_run" as const })));
    } else {
      for (const row of batch) {
        try {
          const result = await captureSignalAssets(row.signal_id, row.url, supa);
          captured += result.captured;
          if (result.status === "error") errors++;
          details.push({ ...row, ...result });
        } catch {
          errors++;
          details.push({ ...row, captured: 0, status: "error" });
        }
      }
    }
    const stats: Stats = { dry_run: dryRun, eligible: eligible.length, processed: dryRun ? 0 : batch.length, captured, errors, details };
    await auditRun(supa, limit, stats);
    return NextResponse.json(stats);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn("[admin/backfill/ambush-assets] POST:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
