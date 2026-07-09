// /api/entity-admin/activations - Run F Activation review queue.

import { NextRequest, NextResponse } from "next/server";
import { getSessionPersona } from "@/lib/auth";
import { isStrategyAdmin } from "@/lib/strategy-roles";
import { getServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUS_FILTERS = new Set([
  "review_pending",
  "confirmed",
  "rejected",
  "archived",
  "all",
]);

type ActivationReviewRow = {
  id: string;
  brand_id: string;
  property_id: string;
};

type SponsorshipOption = {
  id: string;
  brand_id: string;
  property_id: string;
  designation: string;
  designation_text: string | null;
  status: string;
  start_date: string | null;
  end_date: string | null;
  annual_value: number | null;
  currency: string | null;
};

export async function GET(req: NextRequest) {
  const persona = await getSessionPersona();
  if (!persona) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isStrategyAdmin(persona)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const url = new URL(req.url);
  const rawStatus = url.searchParams.get("status") ?? "review_pending";
  const normalizedStatus = rawStatus === "pending" ? "review_pending" : rawStatus;
  const status = STATUS_FILTERS.has(normalizedStatus) ? normalizedStatus : "review_pending";
  const rawLimit = parseInt(url.searchParams.get("limit") ?? "", 10);
  const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(rawLimit, 200)) : 50;

  try {
    const supa = getServiceClient();
    let query = supa
      .from("activation_signals")
      .select(
        `
        *,
        brand:brands!brand_id(canonical_name),
        property:properties!property_id(canonical_name),
        sponsorship:sponsorships!sponsorship_id(
          id, brand_id, property_id, designation, designation_text, status, start_date, end_date,
          annual_value, currency
        ),
        item:items!source_item_id(headline, source_name, published_at)
      `
      )
      .eq("is_deleted", false)
      .order("created_at", { ascending: false })
      .limit(limit);
    if (status !== "all") query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw new Error(error.message);

    const rows = ((data as ActivationReviewRow[] | null) ?? []) as Array<
      ActivationReviewRow & Record<string, unknown>
    >;
    const brandIds = Array.from(new Set(rows.map((row) => row.brand_id).filter(Boolean)));
    const propertyIds = Array.from(new Set(rows.map((row) => row.property_id).filter(Boolean)));
    let sponsorships: SponsorshipOption[] = [];
    if (brandIds.length > 0 && propertyIds.length > 0) {
      const { data: sponsData, error: sponsErr } = await supa
        .from("sponsorships")
        .select(
          `id, brand_id, property_id, designation, designation_text, status,
           start_date, end_date, annual_value, currency`
        )
        .in("brand_id", brandIds)
        .in("property_id", propertyIds)
        .eq("is_deleted", false)
        .order("status", { ascending: true })
        .order("created_at", { ascending: false });
      if (sponsErr) throw new Error(sponsErr.message);
      sponsorships = (sponsData as SponsorshipOption[] | null) ?? [];
    }

    const entries = rows.map((row) => ({
      ...row,
      eligible_sponsorships: sponsorships.filter(
        (s) => s.brand_id === row.brand_id && s.property_id === row.property_id
      ),
    }));
    return NextResponse.json({ entries });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[entity-admin/activations] GET:", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
