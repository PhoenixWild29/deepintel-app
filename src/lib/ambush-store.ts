import { getServiceClient } from "@/lib/supabase";

export interface AmbushProvenance {
  channel: string;
  verified: boolean;
  note: string;
}

export interface AmbushMediaAsset {
  kind: string;
  url: string;
  caption: string;
  source_channel: string;
  verified: boolean;
  captured_at: string;
}
type AmbushMediaRow = AmbushMediaAsset & { signal_id: string };

export interface AmbushAttribution {
  pct_correct: number;
  territory: string;
  method: "survey" | "inferred";
  reading_date: string;
  sample_size: number | null;
}

export type MindshareReadingRow = AmbushAttribution & { category_id: string };

export interface AmbushActivation {
  headline: string;
  assets: string;
  landing: string;
  quality: "strong" | "diluted" | "at_risk";
  integration_score?: number | null;
  placement_count?: number | null;
  reading_date?: string;
}

export type AmbushActivationReading = AmbushActivation & {
  integration_score: number | null;
  placement_count: number | null;
  reading_date: string;
};

export type ActivationReadingRow = Omit<AmbushActivation, "integration_score" | "placement_count" | "reading_date"> & {
  category_id: string;
  integration_score: number | string | null;
  placement_count: number | string | null;
  reading_date: string;
};

export function latestActivationByCategory(rows: ActivationReadingRow[]) {
  const latest = new Map<string, AmbushActivationReading>();
  for (const row of rows) {
    const current = latest.get(row.category_id);
    if (!current || row.reading_date > current.reading_date) {
      latest.set(row.category_id, {
        headline: row.headline,
        assets: row.assets,
        landing: row.landing,
        quality: row.quality,
        integration_score: row.integration_score == null ? null : Number(row.integration_score),
        placement_count: row.placement_count == null ? null : Number(row.placement_count),
        reading_date: row.reading_date,
      });
    }
  }
  return latest;
}

export const AMBUSH_MARKETS = [
  { id: "la", label: "Los Angeles" },
  { id: "sf", label: "Bay Area" },
  { id: "sea", label: "Seattle" },
  { id: "kc", label: "Kansas City" },
  { id: "dal", label: "Dallas" },
  { id: "hou", label: "Houston" },
  { id: "atl", label: "Atlanta" },
  { id: "mia", label: "Miami" },
  { id: "nyc", label: "New York / New Jersey" },
  { id: "phi", label: "Philadelphia" },
  { id: "bos", label: "Boston" },
] as const;

export type AmbushMarketId = (typeof AMBUSH_MARKETS)[number]["id"];
export interface AmbushMarketPresenceRow {
  category_id: string; brand: string; market: string; intensity: number | string; note: string;
}
type AmbushMarket = { label: string; score: number;
  brands: Array<{ brand: string; intensity: number; note: string }> };
export interface AmbushMarkets {
  order: AmbushMarketId[]; byMarket: Record<string, AmbushMarket>;
}

export function rollUpMarkets(rows: AmbushMarketPresenceRow[]): AmbushMarkets {
  const labels = new Map<string, string>(AMBUSH_MARKETS.map(({ id, label }) => [id, label]));
  const validRows = rows.filter((row) => labels.has(row.market));
  if (validRows.length === 0) return { order: [], byMarket: {} };

  const byMarket: AmbushMarkets["byMarket"] = Object.fromEntries(
    AMBUSH_MARKETS.map(({ id, label }) => [id, { label, score: 0, brands: [] }])
  );
  for (const row of validRows) {
    const intensity = Number(row.intensity);
    byMarket[row.market].score += intensity;
    byMarket[row.market].brands.push({ brand: row.brand, intensity, note: row.note });
  }
  for (const market of Object.values(byMarket)) market.brands.sort(
    (a, b) => b.intensity - a.intensity || a.brand.localeCompare(b.brand)
  );
  return { order: AMBUSH_MARKETS.map(({ id }) => id), byMarket };
}

export function latestAttributionByCategory(rows: MindshareReadingRow[]) {
  const latest = new Map<string, AmbushAttribution>();
  for (const row of rows) {
    const current = latest.get(row.category_id);
    if (!current || row.reading_date > current.reading_date) {
      latest.set(row.category_id, {
        pct_correct: Number(row.pct_correct),
        territory: row.territory,
        method: row.method,
        reading_date: row.reading_date,
        sample_size: row.sample_size == null ? null : Number(row.sample_size),
      });
    }
  }
  return latest;
}

export type AmbushRightsStrength = "weak" | "strong" | "strongest";
export interface AmbushRightsAssessment {
  strength: AmbushRightsStrength;
  reasoning: string;
  conflictCategory: string | null;
  conflictingSponsorshipId: string | null;
  reviewedAt: string;
}
export type AmbushRightsAssessmentRow = {
  ambush_signal_id: string;
  proposed_strength: AmbushRightsStrength | null;
  reasoning: string;
  conflict_category: string | null;
  conflicting_sponsorship_id: string | null;
  review_status: "review_pending" | "confirmed" | "rejected";
  reviewed_at: string | null;
  created_at: string;
};

export function latestConfirmedRightsBySignal(rows: AmbushRightsAssessmentRow[]) {
  const latest = new Map<string, AmbushRightsAssessmentRow>();
  for (const row of rows) {
    const current = latest.get(row.ambush_signal_id);
    if (!current || row.created_at > current.created_at) {
      latest.set(row.ambush_signal_id, row);
    }
  }
  const confirmed = new Map<string, AmbushRightsAssessment>();
  for (const [signalId, row] of latest) {
    if (row.review_status !== "confirmed" || !row.proposed_strength || !row.reviewed_at) continue;
    confirmed.set(signalId, {
      strength: row.proposed_strength,
      reasoning: row.reasoning,
      conflictCategory: row.conflict_category,
      conflictingSponsorshipId: row.conflicting_sponsorship_id,
      reviewedAt: row.reviewed_at,
    });
  }
  return confirmed;
}

export interface AmbushSignal {
  id: string;
  recordId: string;
  ambusher: string;
  official: string;
  grade: string;
  confidence: number;
  usageType: string;
  assets: string;
  geography: string;
  platform: string;
  headline: string;
  summary: string;
  reasoning: string;
  provenance: AmbushProvenance[];
  corroboration: string;
  calibration: string;
  reviewState: string;
  media_assets: AmbushMediaAsset[];
  rightsAssessment: AmbushRightsAssessment | null;
}

export interface AmbushCategory {
  id: string;
  label: string;
  property: string;
  official: string;
  headlineNum: string;
  headlineText: string;
  bars: unknown[];
  activation: AmbushActivation;
  attribution: AmbushAttribution | null;
  markets: AmbushMarkets;
  signals: AmbushSignal[];
}

export async function getAmbushCategories(): Promise<AmbushCategory[]> {
  const db = getServiceClient();
  const [
    { data: cats, error: catErr },
    { data: sigs, error: sigErr },
    { data: assets, error: assetErr },
    { data: readings, error: readingErr },
    { data: marketRows, error: marketErr },
    { data: activationRows, error: activationErr },
    { data: rightsRows, error: rightsErr },
  ] =
    await Promise.all([
      db
        .from("ambush_categories")
        .select("*")
        .order("sort_order", { ascending: true }),
      db
        .from("ambush_signals")
        .select("*")
        .order("sort_order", { ascending: true }),
      db
        .from("ambush_signal_assets")
        .select("signal_id, kind, url, caption, source_channel, verified, captured_at"),
      db
        .from("mindshare_readings")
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
  if (catErr) throw catErr;
  if (sigErr) throw sigErr;
  if (assetErr) throw assetErr;
  if (readingErr) throw readingErr;
  if (marketErr) throw marketErr;
  if (activationErr) throw activationErr;
  if (rightsErr) throw rightsErr;

  const attributionByCategory = latestAttributionByCategory(
    (readings ?? []) as MindshareReadingRow[]
  );
  const activationByCategory = latestActivationByCategory(
    (activationRows ?? []) as ActivationReadingRow[]
  );

  const assetsBySignal = new Map<string, AmbushMediaAsset[]>();
  for (const { signal_id, ...asset } of (assets ?? []) as AmbushMediaRow[]) {
    assetsBySignal.set(signal_id, [...(assetsBySignal.get(signal_id) ?? []), asset]);
  }
  const confirmedRights = latestConfirmedRightsBySignal(
    (rightsRows ?? []) as AmbushRightsAssessmentRow[]
  );

  const byCat = new Map<string, AmbushSignal[]>();
  for (const s of sigs ?? []) {
    const arr = byCat.get(s.category_id) ?? [];
    arr.push({
      id: s.slug ?? s.id,
      recordId: s.id,
      ambusher: s.ambusher,
      official: s.official,
      grade: s.grade,
      confidence: Number(s.confidence),
      usageType: s.usage_type,
      assets: s.assets,
      geography: s.geography,
      platform: s.platform,
      headline: s.headline,
      summary: s.summary,
      reasoning: s.reasoning,
      provenance: (s.provenance ?? []) as AmbushProvenance[],
      corroboration: s.corroboration,
      calibration: s.calibration,
      reviewState: s.review_state,
      media_assets: assetsBySignal.get(s.id) ?? [],
      rightsAssessment: confirmedRights.get(s.id) ?? null,
    });
    byCat.set(s.category_id, arr);
  }

  return (cats ?? []).map((c) => ({
    id: c.id,
    label: c.label,
    property: c.property,
    official: c.official,
    headlineNum: c.headline_num,
    headlineText: c.headline_text,
    bars: (c.bars ?? []) as unknown[],
    activation: activationByCategory.get(c.id) ?? (c.activation ?? {}) as AmbushActivation,
    attribution: attributionByCategory.get(c.id) ?? null,
    markets: rollUpMarkets(
      ((marketRows ?? []) as AmbushMarketPresenceRow[]).filter((row) => row.category_id === c.id)
    ),
    signals: byCat.get(c.id) ?? [],
  }));
}

export async function reviewAmbushSignal(
  id: string,
  action: "confirm" | "dismiss",
  personaId: string
): Promise<boolean> {
  const db = getServiceClient();
  const fn =
    action === "confirm" ? "ambush_confirm_signal" : "ambush_dismiss_signal";
  const { data, error } = await db.rpc(fn, {
    p_signal_id: id,
    p_reviewer_persona_id: personaId,
  });
  if (error) throw error;
  return data === true;
}
