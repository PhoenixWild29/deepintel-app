import { computeRiskFactor, type RiskFactor } from "@/lib/ambush-risk";
import {
  latestAttributionByCategory,
  latestActivationByCategory,
  latestConfirmedRightsBySignal,
  rollUpMarkets,
  type AmbushAttribution,
  type AmbushActivation,
  type ActivationReadingRow,
  type AmbushMarketPresenceRow,
  type AmbushMarkets,
  type AmbushMediaAsset,
  type AmbushProvenance,
  type AmbushRightsAssessment,
  type AmbushRightsAssessmentRow,
  type MindshareReadingRow,
} from "@/lib/ambush-store";
import { getServiceClient } from "@/lib/supabase";

type ServiceClient = ReturnType<typeof getServiceClient>;
type CategoryRow = {
  id: string; label: string; property: string; official: string;
  bars: unknown; activation: unknown; sort_order: number;
};
type WatchlistRow = {
  category_id: string; brand: string; stratum: string;
  weight: number | string; active: boolean;
};
type SignalRow = {
  id: string; category_id: string; ambusher: string; official: string;
  grade: string; confidence: number | string; usage_type: string; assets: string;
  geography: string; platform: string; headline: string; summary: string;
  reasoning: string; provenance: unknown; corroboration: string; review_state: string;
};
type AssetRow = AmbushMediaAsset & { signal_id: string };

export interface AmbushLandscapeSignal {
  id: string; ambusher: string; official: string; grade: string; confidence: number;
  usage_type: string; assets: string; geography: string; platform: string;
  headline: string; summary: string; reasoning: string;
  provenance: AmbushProvenance[]; corroboration: string; review_state: string;
  media_assets: AmbushMediaAsset[];
  rights_assessment: AmbushRightsAssessment | null;
}

export interface AmbushLandscapeCategory {
  category: { id: string; label: string; property: string; official: string };
  risk_factor: RiskFactor;
  attribution: AmbushAttribution | null;
  activation: AmbushActivation;
  markets: AmbushMarkets;
  share_of_voice: unknown[];
  watchlist: Array<{ brand: string; stratum: string; weight: number; active: boolean }>;
  signals: AmbushLandscapeSignal[];
  generated_at: string;
}

const STRATUM_ORDER: Record<string, number> = {
  super: 0, strong: 1, mid: 2, small: 3, boutique: 4,
};

export async function getAmbushLandscape(
  categoryId?: string
): Promise<AmbushLandscapeCategory[]> {
  const db: ServiceClient = getServiceClient();
  const [categoryResult, watchlistResult, signalResult, assetResult, readingResult, marketResult, activationResult, rightsResult] = await Promise.all([
    db.from("ambush_categories").select("id, label, property, official, bars, activation, sort_order"),
    db.from("ambush_watchlist").select("category_id, brand, stratum, weight, active"),
    db.from("ambush_signals").select(
      "id, category_id, ambusher, official, grade, confidence, usage_type, assets, geography, platform, headline, summary, reasoning, provenance, corroboration, review_state"
    ),
    db.from("ambush_signal_assets").select(
      "signal_id, kind, url, caption, source_channel, verified, captured_at"
    ),
    db.from("mindshare_readings")
      .select("category_id, pct_correct, territory, method, reading_date, sample_size")
      .order("reading_date", { ascending: false }),
    db.from("ambush_market_presence")
      .select("category_id, brand, market, intensity, note"),
    db.from("activation_readings")
      .select("category_id, headline, assets, landing, quality, integration_score, placement_count, reading_date")
      .order("reading_date", { ascending: false }),
    db.from("ambush_rights_assessments")
      .select("ambush_signal_id, proposed_strength, reasoning, conflict_category, conflicting_sponsorship_id, review_status, reviewed_at, created_at")
      .eq("is_deleted", false)
      .order("created_at", { ascending: false }),
  ]);
  if (categoryResult.error) throw categoryResult.error;
  if (watchlistResult.error) throw watchlistResult.error;
  if (signalResult.error) throw signalResult.error;
  if (assetResult.error) throw assetResult.error;
  if (readingResult.error) throw readingResult.error;
  if (marketResult.error) throw marketResult.error;
  if (activationResult.error) throw activationResult.error;
  if (rightsResult.error) throw rightsResult.error;

  const categories = ((categoryResult.data as CategoryRow[] | null) ?? [])
    .filter((row) => !categoryId || row.id === categoryId)
    .sort((a, b) => a.sort_order - b.sort_order);
  const watchlist = ((watchlistResult.data as WatchlistRow[] | null) ?? []).map((row) => ({
    ...row,
    weight: Number(row.weight),
  }));
  const signals = (signalResult.data as SignalRow[] | null) ?? [];
  const attributionByCategory = latestAttributionByCategory(
    (readingResult.data as MindshareReadingRow[] | null) ?? []
  );
  const activationByCategory = latestActivationByCategory(
    (activationResult.data as ActivationReadingRow[] | null) ?? []
  );
  const assetsBySignal = new Map<string, AmbushMediaAsset[]>();
  for (const { signal_id, ...asset } of (assetResult.data as AssetRow[] | null) ?? []) {
    assetsBySignal.set(signal_id, [...(assetsBySignal.get(signal_id) ?? []), asset]);
  }
  const confirmedRights = latestConfirmedRightsBySignal(
    ((rightsResult.data as AmbushRightsAssessmentRow[] | null) ?? [])
  );
  const generatedAt = new Date().toISOString();

  return categories.map((category) => {
    const categoryWatchlist = watchlist.filter((row) => row.category_id === category.id);
    const activeWatchlist = categoryWatchlist
      .filter((row) => row.active)
      .sort(
        (a, b) =>
          (STRATUM_ORDER[a.stratum] ?? Number.MAX_SAFE_INTEGER) -
            (STRATUM_ORDER[b.stratum] ?? Number.MAX_SAFE_INTEGER) ||
          a.brand.localeCompare(b.brand)
      )
      .map(({ brand, stratum, weight, active }) => ({ brand, stratum, weight, active }));
    const categorySignals = signals
      .filter((row) => row.category_id === category.id)
      .map((row) => ({
        id: row.id,
        ambusher: row.ambusher,
        official: row.official,
        grade: row.grade,
        confidence: Number(row.confidence),
        usage_type: row.usage_type,
        assets: row.assets,
        geography: row.geography,
        platform: row.platform,
        headline: row.headline,
        summary: row.summary,
        reasoning: row.reasoning,
        provenance: (row.provenance ?? []) as AmbushProvenance[],
        corroboration: row.corroboration,
        review_state: row.review_state,
        media_assets: assetsBySignal.get(row.id) ?? [],
        rights_assessment: confirmedRights.get(row.id) ?? null,
      }));

    return {
      category: {
        id: category.id,
        label: category.label,
        property: category.property,
        official: category.official,
      },
      risk_factor: computeRiskFactor(categoryWatchlist),
      attribution: attributionByCategory.get(category.id) ?? null,
      activation: activationByCategory.get(category.id)
        ?? (category.activation ?? {}) as AmbushActivation,
      markets: rollUpMarkets(
        ((marketResult.data as AmbushMarketPresenceRow[] | null) ?? [])
          .filter((row) => row.category_id === category.id)
      ),
      share_of_voice: (category.bars ?? []) as unknown[],
      watchlist: activeWatchlist,
      signals: categorySignals,
      generated_at: generatedAt,
    };
  });
}
