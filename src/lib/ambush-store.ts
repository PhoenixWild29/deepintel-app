import { getServiceClient } from "@/lib/supabase";

export interface AmbushProvenance {
  channel: string;
  verified: boolean;
  note: string;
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
}

export interface AmbushCategory {
  id: string;
  label: string;
  property: string;
  official: string;
  headlineNum: string;
  headlineText: string;
  bars: unknown[];
  activation: unknown;
  signals: AmbushSignal[];
}

export async function getAmbushCategories(): Promise<AmbushCategory[]> {
  const db = getServiceClient();
  const [{ data: cats, error: catErr }, { data: sigs, error: sigErr }] =
    await Promise.all([
      db
        .from("ambush_categories")
        .select("*")
        .order("sort_order", { ascending: true }),
      db
        .from("ambush_signals")
        .select("*")
        .order("sort_order", { ascending: true }),
    ]);
  if (catErr) throw catErr;
  if (sigErr) throw sigErr;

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
    activation: (c.activation ?? {}) as unknown,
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
