import type { BriefInputItem } from "@/lib/morning-brief";
import { FOCUS_AREA_KEYS, FOCUS_AREA_TAG_PREFIX, type FocusAreaKey } from "@/lib/focus-areas";
import {
  buildHotLeadGroups,
  hotLeadCount,
  renderHotLeadsBlock,
  type HotLeadGroup,
  type HotLeadInput,
} from "@/lib/hot-leads";
import {
  buySignalProvenance,
  filingPublisher,
  internalOrSeededProvenance,
  publicPublishedProvenance,
  unknownProvenance,
  withRenderedItem,
  type DigestItemProvenanceBySection,
  type ItemProvenance,
} from "@/lib/digest-provenance";
import { renderBuySignalOrganization } from "@/lib/buy-signals";
import {
  DIGEST_RECOVERY_WINDOW_HOURS,
  SALES_PERSONAS,
  appendRecoveredItems,
  selectDigestRecoveryItems,
  uniqueDigestItemIds,
} from "@/lib/digest-eligibility";
import { digestPublicUrlSuffix } from "@/lib/digest-public-url";
import { getGoogleNewsRssHealth } from "@/lib/sources/google-news-access";

export type CitedDigestLine = {
  text: string;
  sourceName: string;
  date: string;
  provenance: ItemProvenance;
};

export type DigestProvenanceSummary = {
  itemsScored: number;
  buySignalsQualified: number;
  buySignalsNew: number;
  sourceCounts: Array<{ source: string; count: number }>;
  disabledSources: Array<{ source: string; reason: string }>;
};

export type DigestSections = {
  briefingNarrative: string;
  briefingNarrativeIsFallback?: boolean;
  briefingNarrativeProvenance: ItemProvenance;
  provenanceSummary?: DigestProvenanceSummary;
  topItems: CitedDigestLine[];
  sponsorships: CitedDigestLine[];
  buySignals: CitedDigestLine[];
  hotLeads: HotLeadGroup[];
  recommendedActions: CitedDigestLine[];
  ambushRadar: CitedDigestLine[];
  focusAreas: Record<FocusAreaKey, CitedDigestLine[]>;
  renewals: CitedDigestLine[];
  venueOpportunities?: CitedDigestLine[];
  recoveredItemCount?: number;
  includedItemIds?: string[];
};

export type GeneratedDigest = {
  id: string;
  digestDate: string;
  fileName: string;
  markdown: string;
  sectionCounts: Record<string, number>;
  itemProvenance: DigestItemProvenanceBySection;
  includedItemIds: string[];
  reused: boolean;
};

type DigestMode = "scheduled" | "on_demand";

const FOCUS_PERSONA_MAP: Record<string, FocusAreaKey> = {
  ryan: "charlotte-market",
  dave: "college-athletics",
  michael: "golf-premium",
};
const SEVERITY_ORDER: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function day(value: string | null | undefined, fallback: string): string {
  if (!value) return fallback;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString().slice(0, 10);
}

function line(entry: CitedDigestLine): string {
  return `- ${entry.text} - Source: ${entry.sourceName}; Date: ${entry.date}${digestPublicUrlSuffix(entry.provenance.canonical_public_url)}`;
}

function renderSection(title: string, entries: CitedDigestLine[], empty: CitedDigestLine): string[] {
  return [`## ${title}`, "", ...(entries.length ? entries.map(line) : [line(empty)]), ""];
}

function emptyLine(text: string, digestDate: string): CitedDigestLine {
  return {
    text,
    sourceName: "DeepIntel digest window",
    date: digestDate,
    provenance: unknownProvenance(),
  };
}

function renderFocusAreas(
  digestDate: string,
  focusAreas: Record<FocusAreaKey, CitedDigestLine[]>,
): string[] {
  const rows = ["## Focus areas", ""];
  for (const key of FOCUS_AREA_KEYS) {
    const entries = focusAreas[key];
    rows.push(`### ${key}`, "");
    rows.push(...(entries.length ? entries.map(line) : [line(emptyLine("No new items in this window", digestDate))]));
    rows.push("");
  }
  return rows;
}

const EMPTY_PROVENANCE_SUMMARY: DigestProvenanceSummary = {
  itemsScored: 0,
  buySignalsQualified: 0,
  buySignalsNew: 0,
  sourceCounts: [],
  disabledSources: [],
};

function conciseDisabledReason(reason: unknown): string {
  const value = typeof reason === "string" ? reason.trim() : "";
  if (!value) return "unknown";
  if (/robots\.txt disallows \/rss\/search/i.test(value)) return "robots.txt disallows /rss/search";
  return value;
}

export function collectDigestDisabledSources(): DigestProvenanceSummary["disabledSources"] {
  const health = { google_news_rss: getGoogleNewsRssHealth() };
  return Object.entries(health)
    .filter(([, source]) => source.status === "disabled")
    .map(([source, healthSource]) => ({
      source: source.replace(/_/g, " "),
      reason: conciseDisabledReason(healthSource.reason),
    }))
    .sort((left, right) => left.source.localeCompare(right.source));
}

function sourceCounts(rows: readonly Record<string, unknown>[]): DigestProvenanceSummary["sourceCounts"] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const source = String(row.source || "unknown_source");
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([source, count]) => ({ source, count }));
}

function numberFromSummary(summary: unknown, key: string): number | null {
  if (!summary || typeof summary !== "object") return null;
  const value = (summary as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function buySignalsQualifiedFromCronRuns(rows: readonly Record<string, unknown>[]): number {
  return rows.reduce((total, row) => {
    const summary = row.summary;
    return total
      + (numberFromSummary(summary, "selected")
        ?? numberFromSummary(summary, "detected")
        ?? numberFromSummary(summary, "inserted")
        ?? 0);
  }, 0);
}

function buySignalsNewFromCronRuns(rows: readonly Record<string, unknown>[]): number {
  return rows.reduce((total, row) => total + (numberFromSummary(row.summary, "inserted") ?? 0), 0);
}

export async function collectDigestProvenanceSummary(
  windowStart: string,
  windowEnd: string,
): Promise<DigestProvenanceSummary> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const [itemsResult, buySignalRunsResult] = await Promise.all([
    supa
      .from("items")
      .select("source")
      .not("reasoned_at", "is", null)
      .gte("reasoned_at", windowStart)
      .lte("reasoned_at", windowEnd),
    supa
      .from("cron_runs")
      .select("summary")
      .eq("job", "refresh-buy-signals")
      .eq("ok", true)
      .gte("finished_at", windowStart)
      .lte("finished_at", windowEnd),
  ]);

  if (itemsResult.error) throw new Error(`Digest provenance query failed: ${itemsResult.error.message}`);
  if (buySignalRunsResult.error) {
    throw new Error(`Digest buy-signals health query failed: ${buySignalRunsResult.error.message}`);
  }

  return {
    itemsScored: itemsResult.data?.length ?? 0,
    buySignalsQualified: buySignalsQualifiedFromCronRuns(
      (buySignalRunsResult.data ?? []) as Record<string, unknown>[],
    ),
    buySignalsNew: buySignalsNewFromCronRuns(
      (buySignalRunsResult.data ?? []) as Record<string, unknown>[],
    ),
    sourceCounts: sourceCounts((itemsResult.data ?? []) as Record<string, unknown>[]),
    disabledSources: collectDigestDisabledSources(),
  };
}

export function renderDigestProvenanceBlock(
  summary: DigestProvenanceSummary | undefined,
): string[] {
  const data = summary ?? EMPTY_PROVENANCE_SUMMARY;
  const rows = [
    "digest_provenance:",
    `items_scored: ${data.itemsScored}`,
    `buy_signals_qualified: ${data.buySignalsQualified}`,
    `buy_signals_new: ${data.buySignalsNew}`,
  ];

  if (data.sourceCounts.length) {
    rows.push(...data.sourceCounts.map((entry) => `source_count: ${entry.source}, ${entry.count}`));
  } else {
    rows.push("source_count: none, 0");
  }

  if (data.disabledSources.length) {
    rows.push(...data.disabledSources.map((entry) => (
      `disabled_source: ${entry.source}, disabled, ${entry.reason}`
    )));
  } else {
    rows.push("disabled_source: none");
  }

  return [...rows, ""];
}

function citedProvenance(entries: readonly CitedDigestLine[]) {
  return entries.map((entry) => withRenderedItem(entry.text, entry.provenance));
}

export function collectDigestItemProvenance(sections: DigestSections): DigestItemProvenanceBySection {
  return {
    briefing_narrative: sections.briefingNarrative
      ? [withRenderedItem(sections.briefingNarrative, sections.briefingNarrativeProvenance)]
      : [],
    top_items: citedProvenance(sections.topItems),
    sponsorship_detections: citedProvenance(sections.sponsorships),
    buy_signals: citedProvenance(sections.buySignals),
    hot_leads: sections.hotLeads.flatMap((group) => group.signals.map((signal) => withRenderedItem(
      `${group.isCanonical ? "Organization" : "Unresolved organization alias (not canonical)"}: ${group.organization} | [${signal.signalType}] ${signal.whatHappened}`,
      publicPublishedProvenance(
        signal.sourceUrl,
        filingPublisher(signal.signalType, group.canonicalOrganization ?? group.organization, signal.sourceName),
      ),
    ))),
    recommended_actions: citedProvenance(sections.recommendedActions),
    ambush_radar: citedProvenance(sections.ambushRadar),
    focus_area_charlotte_market: citedProvenance(sections.focusAreas["charlotte-market"]),
    focus_area_college_athletics: citedProvenance(sections.focusAreas["college-athletics"]),
    focus_area_golf_premium: citedProvenance(sections.focusAreas["golf-premium"]),
    renewals: citedProvenance(sections.renewals),
    venue_opportunities: citedProvenance(sections.venueOpportunities ?? []),
  };
}

export function renderSalesIntelDigest(
  digestDate: string,
  sections: DigestSections,
): {
  markdown: string;
  sectionCounts: Record<string, number>;
  itemProvenance: DigestItemProvenanceBySection;
  includedItemIds: string[];
} {
  const rows = [
    "# Daily Sales Intelligence Digest",
    "",
    `Generated for ${digestDate}. Internal delivery is controlled by the digest email gate.`,
    "",
    ...renderDigestProvenanceBlock(sections.provenanceSummary),
    "## Briefing narrative",
    "",
    sections.briefingNarrative || "No new items in this window",
    ...(sections.recoveredItemCount && sections.recoveredItemCount > 0
      ? [
          "",
          `Narrative scope: the narrative above covers current-window items only and does not account for the ${sections.recoveredItemCount} recovered item(s) shown in the sections below.`,
        ]
      : []),
    "",
    `Source: DeepIntel morning brief generator; Date: ${digestDate}`,
    "",
    ...renderSection(
      "Top items by severity for sales personas",
      sections.topItems,
      emptyLine("No qualifying sales-persona items were found in the source window.", digestDate),
    ),
    ...renderSection(
      "New sponsorship detections",
      sections.sponsorships,
      emptyLine("No new sponsorship detections were found in the source window.", digestDate),
    ),
    ...renderSection(
      "Buy signals",
      sections.buySignals,
      emptyLine("No new buy signals in this window.", digestDate),
    ),
    ...renderHotLeadsBlock(digestDate, sections.hotLeads),
    ...renderSection(
      "Top to Act On",
      sections.recommendedActions,
      emptyLine("No recommended actions in this window", digestDate),
    ),
    ...renderSection(
      "Ambush radar",
      sections.ambushRadar,
      emptyLine("No competitor or ambush signals in this window", digestDate),
    ),
    ...renderFocusAreas(digestDate, sections.focusAreas),
    ...renderSection(
      "Renewals due and overdue",
      sections.renewals,
      emptyLine("No renewals due or overdue were found.", digestDate),
    ),
    ...renderSection(
      "Venue opportunities",
      sections.venueOpportunities ?? [],
      emptyLine(
        sections.venueOpportunities === undefined
          ? "Venue opportunity data is unavailable."
          : "No reviewed venue opportunities were found.",
        digestDate,
      ),
    ),
  ];

  return {
    markdown: `${rows.join("\n").trim()}\n`,
    itemProvenance: collectDigestItemProvenance(sections),
    includedItemIds: uniqueDigestItemIds(sections.includedItemIds ?? []),
    sectionCounts: {
      briefing_narrative: sections.briefingNarrative && !sections.briefingNarrativeIsFallback ? 1 : 0,
      top_items: sections.topItems.length,
      sponsorship_detections: sections.sponsorships.length,
      buy_signals: sections.buySignals.length,
      hot_leads: hotLeadCount(sections.hotLeads),
      recommended_actions: sections.recommendedActions.length,
      ambush_radar: sections.ambushRadar.length,
      focus_area_charlotte_market: sections.focusAreas["charlotte-market"].length,
      focus_area_college_athletics: sections.focusAreas["college-athletics"].length,
      focus_area_golf_premium: sections.focusAreas["golf-premium"].length,
      renewals: sections.renewals.length,
      venue_opportunities: sections.venueOpportunities?.length ?? 0,
    },
  };
}

function sortedItems<T extends Record<string, unknown>>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => {
    const severity = (SEVERITY_ORDER[String(a.severity)] ?? 99) - (SEVERITY_ORDER[String(b.severity)] ?? 99);
    if (severity) return severity;
    return String(b.published_at ?? "").localeCompare(String(a.published_at ?? ""));
  });
}

function itemLine(item: Record<string, unknown>, digestDate: string): CitedDigestLine {
  return {
    text: `[${String(item.severity).toUpperCase()}] ${String(item.headline)}`,
    sourceName: String(item.source_name || item.source || "Unknown source"),
    date: day(item.published_at as string | null, digestDate),
    provenance: publicPublishedProvenance(item.url, item.source_name || item.source),
  };
}

export function itemFocusAreas(item: Record<string, unknown>): FocusAreaKey[] {
  const tags = Array.isArray(item.tags) ? item.tags.map(String) : [];
  const personas = Array.isArray(item.persona_relevance) ? item.persona_relevance.map(String) : [];
  return FOCUS_AREA_KEYS.filter((key) =>
    tags.includes(key)
    || tags.includes(`${FOCUS_AREA_TAG_PREFIX}${key}`)
    || personas.some((persona) => FOCUS_PERSONA_MAP[persona] === key),
  );
}

function dealSource(notes: unknown): string {
  const value = String(notes || "");
  return value.toLowerCase().includes("demo seed")
    ? "DeepIntel Deal Ops (DEMO-SEEDED: public knowledge, manual entry)"
    : "DeepIntel Deal Ops";
}

function isDemoSeededDeal(notes: unknown): boolean {
  return String(notes || "").toLowerCase().includes("demo seed");
}

export async function collectSalesIntelDigestSections(
  windowStart: string,
  windowEnd: string,
): Promise<DigestSections> {
  const { getServiceClient } = await import("@/lib/supabase");
  const { generateMorningBrief } = await import("@/lib/morning-brief");
  const { getVenueOpportunities, venueOpportunitiesToDigestLines } = await import("@/lib/venue-opportunities");
  const supa = getServiceClient();
  const digestDate = windowEnd.slice(0, 10);
  const recoveryStart = new Date(
    Date.parse(windowEnd) - DIGEST_RECOVERY_WINDOW_HOURS * 60 * 60 * 1000,
  ).toISOString();

  const [
    itemsResult,
    recoveryResult,
    appearancesResult,
    detectionsResult,
    renewalsResult,
    tasksResult,
    ambushResult,
    activationsResult,
    buySignalsResult,
    provenanceSummary,
    venueOpportunities,
  ] = await Promise.all([
    supa
      .from("items")
      .select("id, headline, severity, source, source_category, source_name, published_at, url, persona_relevance, ai_summary, ai_actions, tags")
      .gte("published_at", windowStart)
      .lte("published_at", windowEnd)
      .overlaps("persona_relevance", SALES_PERSONAS)
      .limit(50),
    supa
      .from("items")
      .select("id, headline, severity, source, source_category, source_name, published_at, reasoned_at, url, persona_relevance, ai_summary, ai_actions, tags")
      .gte("published_at", recoveryStart)
      .lt("published_at", windowStart)
      .lte("reasoned_at", windowEnd)
      .overlaps("persona_relevance", SALES_PERSONAS),
    supa
      .from("sales_intel_digest_items")
      .select("item_id, story_key"),
    supa
      .from("resolver_review_queue")
      .select("id, source_item_id, candidate_new_brand_name, candidate_new_property_name, review_status, created_at")
      .eq("is_sponsorship_event", true)
      .gte("created_at", windowStart)
      .lte("created_at", windowEnd)
      .order("created_at", { ascending: false })
      .limit(10),
    supa
      .from("deals")
      .select("id, deal_name, renewal_target_date, end_date, notes, accounts(canonical_name)")
      .eq("status", "active")
      .lte("renewal_target_date", new Date(Date.parse(`${digestDate}T00:00:00Z`) + 200 * 86_400_000).toISOString().slice(0, 10))
      .order("renewal_target_date", { ascending: true })
      .limit(20),
    supa
      .from("deal_tasks")
      .select("id, deal_id, due_date, status, source, deals(deal_name, notes, accounts(canonical_name))")
      .eq("status", "open")
      .lte("due_date", digestDate)
      .order("due_date", { ascending: true })
      .limit(20),
    supa
      .from("ambush_signals")
      .select("id, source_item_id, ambusher, official, headline, confidence, review_state, created_at")
      .gte("created_at", windowStart)
      .lte("created_at", windowEnd)
      .order("created_at", { ascending: false })
      .limit(20),
    supa
      .from("activation_signals")
      .select("id, source_item_id, headline, confidence, status, source_label, observed_at, created_at")
      .eq("is_ambush_candidate", true)
      .eq("is_deleted", false)
      .gte("created_at", windowStart)
      .lte("created_at", windowEnd)
      .order("created_at", { ascending: false })
      .limit(20),
    supa
      .from("buy_signals")
      .select("signal_type, organization, organization_alias, what_happened, source_name, source_url, published_at, relevant_passage, created_at")
      .gte("published_at", windowStart)
      .lte("published_at", windowEnd)
      .order("published_at", { ascending: false })
      .limit(42),
    collectDigestProvenanceSummary(windowStart, windowEnd),
    getVenueOpportunities(),
  ]);

  for (const result of [
    itemsResult,
    recoveryResult,
    appearancesResult,
    detectionsResult,
    renewalsResult,
    tasksResult,
    ambushResult,
    activationsResult,
  ]) {
    if (result.error) throw new Error(`Digest query failed: ${result.error.message}`);
  }
  const buySignalsUnavailable = Boolean(
    buySignalsResult.error
    && /buy_signals.*(does not exist|schema cache)|relation.*buy_signals/i.test(buySignalsResult.error.message),
  );
  if (buySignalsResult.error && !buySignalsUnavailable) {
    throw new Error(`Digest buy-signals query failed: ${buySignalsResult.error.message}`);
  }

  const relatedItemIds = new Set<string>();
  for (const row of [
    ...(detectionsResult.data ?? []),
    ...(ambushResult.data ?? []),
    ...(activationsResult.data ?? []),
  ] as Record<string, unknown>[]) {
    if (typeof row.source_item_id === "string") relatedItemIds.add(row.source_item_id);
  }

  const currentWindowItems = sortedItems((itemsResult.data ?? []) as Array<Record<string, unknown> & { id: string }>);
  const currentWindowTopItems = currentWindowItems.slice(0, 10);
  const appearances = (appearancesResult.data ?? []) as {
    item_id: string;
    story_key: string;
  }[];
  const recoveryItems = sortedItems(selectDigestRecoveryItems({
    candidates: (recoveryResult.data ?? []) as Array<Record<string, unknown> & {
      id: string;
      headline: string;
      source_name?: string | null;
      published_at: string;
      reasoned_at?: string | null;
      persona_relevance?: string[];
    }>,
    windowStart,
    windowEnd,
    appearedItemIds: new Set(appearances.map((entry) => entry.item_id)),
    appearedStoryKeys: new Set(appearances.map((entry) => entry.story_key)),
    specializedItemIds: relatedItemIds,
    currentWindowItemIds: new Set(currentWindowItems.map((item) => String(item.id))),
  }));
  console.info(JSON.stringify({
    event: "sales_intel_digest_recovery",
    digest_date: digestDate,
    admitted_count: recoveryItems.length,
  }));
  const allItems = [...currentWindowItems, ...recoveryItems];
  const topItems = appendRecoveredItems(currentWindowTopItems, recoveryItems);
  const narrativeInput: BriefInputItem[] = currentWindowTopItems.map((item) => ({
    severity: String(item.severity),
    source_category: String(item.source_category || "sales-intelligence"),
    headline: String(item.headline),
    ai_summary: typeof item.ai_summary === "string" ? item.ai_summary : null,
    action_for_them: typeof item.ai_actions === "object" && item.ai_actions
      ? String((item.ai_actions as Record<string, unknown>).dave || "") || null
      : null,
  }));
  const briefingNarrative = narrativeInput.length
    ? await generateMorningBrief(
        "dave",
        "Dave",
        "Sales and college athletics",
        narrativeInput,
      )
    : null;
  const relatedItems = new Map<string, Record<string, unknown>>();
  if (relatedItemIds.size) {
    const result = await supa
      .from("items")
      .select("id, headline, source, source_name, url, published_at")
      .in("id", [...relatedItemIds]);
    if (result.error) throw new Error(`Digest source query failed: ${result.error.message}`);
    for (const item of (result.data ?? []) as Record<string, unknown>[]) relatedItems.set(String(item.id), item);
  }

  const recommendedActions: CitedDigestLine[] = [];
  for (const item of topItems) {
    if (!item.ai_actions || typeof item.ai_actions !== "object") continue;
    for (const [persona, action] of Object.entries(item.ai_actions as Record<string, unknown>)) {
      if (typeof action !== "string" || !action.trim()) continue;
      recommendedActions.push({
        text: `[${String(item.severity).toUpperCase()}] ${String(item.headline)} | FOR: ${persona.toUpperCase()} - ${action.trim()}`,
        sourceName: String(item.source_name || item.source || "Unknown source"),
        date: day(item.published_at as string | null, digestDate),
        provenance: internalOrSeededProvenance({
          url: item.url,
          publisher: item.source_name || item.source,
        }),
      });
    }
  }

  const focusAreas: Record<FocusAreaKey, CitedDigestLine[]> = {
    "charlotte-market": [],
    "college-athletics": [],
    "golf-premium": [],
  };
  for (const item of allItems) {
    for (const focusArea of itemFocusAreas(item)) focusAreas[focusArea].push(itemLine(item, digestDate));
  }

  const ambushRadar: CitedDigestLine[] = [
    ...((ambushResult.data ?? []) as Record<string, unknown>[]).map((row) => {
      const sourceItem = relatedItems.get(String(row.source_item_id)) ?? {};
      const seeded = !row.source_item_id;
      return {
        text: `${seeded ? "[SEEDED DEMO DATA] " : ""}${String(row.headline)} | Ambusher: ${String(row.ambusher)} | Official: ${String(row.official)} | Confidence: ${Math.round(Number(row.confidence) * 100)}% | Review: ${String(row.review_state)}`,
        sourceName: seeded
          ? "DeepIntel Ambush Radar demo seed"
          : String(sourceItem.source_name || sourceItem.source || "DeepIntel Ambush Radar"),
        date: day(sourceItem.published_at as string | null, day(row.created_at as string | null, digestDate)),
        provenance: internalOrSeededProvenance({
          url: sourceItem.url,
          publisher: sourceItem.source_name || sourceItem.source,
        }),
      };
    }),
    ...((activationsResult.data ?? []) as Record<string, unknown>[]).map((row) => {
      const sourceItem = relatedItems.get(String(row.source_item_id)) ?? {};
      return {
        text: `${String(row.headline)} | Confidence: ${Math.round(Number(row.confidence) * 100)}% | Review: ${String(row.status)}`,
        sourceName: String(row.source_label || "DeepIntel activation classifier"),
        date: day(row.observed_at as string | null, day(row.created_at as string | null, digestDate)),
        provenance: internalOrSeededProvenance({
          url: sourceItem.url,
          publisher: sourceItem.source_name || sourceItem.source,
        }),
      };
    }),
  ];

  const sponsorshipSourceUrls = new Set<string>();
  for (const row of (detectionsResult.data ?? []) as Record<string, unknown>[]) {
    const sourceItem = relatedItems.get(String(row.source_item_id));
    if (typeof sourceItem?.url === "string") sponsorshipSourceUrls.add(sourceItem.url);
  }
  const hotLeads = buildHotLeadGroups(
    (buySignalsResult.data ?? []) as HotLeadInput[],
    sponsorshipSourceUrls,
  );

  const focusItemIds = allItems
    .filter((item) => itemFocusAreas(item).length > 0)
    .map((item) => String(item.id));
  const venueItemIds = venueOpportunities.map((entry) => entry.source_item_id);
  const includedItemIds = uniqueDigestItemIds(
    topItems.map((item) => String(item.id)),
    focusItemIds,
    [...relatedItemIds],
    venueItemIds,
  );

  return {
    briefingNarrative: briefingNarrative?.text ?? "",
    briefingNarrativeIsFallback: briefingNarrative ? briefingNarrative.fallback !== "none" : false,
    briefingNarrativeProvenance: internalOrSeededProvenance(),
    provenanceSummary,
    topItems: topItems.map((item) => itemLine(item, digestDate)),
    sponsorships: ((detectionsResult.data ?? []) as Record<string, unknown>[]).map((row) => {
      const sourceItem = relatedItems.get(String(row.source_item_id)) ?? {};
      const entities = [row.candidate_new_brand_name, row.candidate_new_property_name].filter(Boolean).join(" x ");
      return {
        text: `${entities || String(sourceItem.headline || "Sponsorship event awaiting entity review")} | Review: ${String(row.review_status)}`,
        sourceName: String(sourceItem.source_name || sourceItem.source || "DeepIntel sponsorship resolver"),
        date: day(sourceItem.published_at as string | null, day(row.created_at as string | null, digestDate)),
        provenance: internalOrSeededProvenance({
          url: sourceItem.url,
          publisher: sourceItem.source_name || sourceItem.source,
        }),
      };
    }),
    buySignals: ((buySignalsResult.data ?? []) as Record<string, unknown>[]).map((row) => ({
      text: `[${String(row.signal_type)}] ${renderBuySignalOrganization({
        organization: typeof row.organization === "string" ? row.organization : null,
        organization_alias: typeof row.organization_alias === "string" ? row.organization_alias : null,
      })} | ${String(row.what_happened)}${row.relevant_passage ? ` | Passage: ${String(row.relevant_passage)}` : ""}`,
      sourceName: String(row.source_name || "Unknown source"),
      date: day(row.published_at as string | null, day(row.created_at as string | null, digestDate)),
      provenance: buySignalProvenance(row),
    })),
    hotLeads,
    recommendedActions,
    ambushRadar,
    focusAreas,
    renewals: [
      ...((renewalsResult.data ?? []) as Record<string, unknown>[]).map((row) => {
        const account = Array.isArray(row.accounts) ? row.accounts[0] : row.accounts;
        const accountName = account && typeof account === "object" ? (account as Record<string, unknown>).canonical_name : null;
        return {
          text: `${accountName ? `${accountName}: ` : ""}${String(row.deal_name)} renewal target ${String(row.renewal_target_date)}`,
          sourceName: dealSource(row.notes),
          date: day(row.renewal_target_date as string | null, digestDate),
          provenance: internalOrSeededProvenance({
            demoSeededDealOps: isDemoSeededDeal(row.notes),
          }),
        };
      }),
      ...((tasksResult.data ?? []) as Record<string, unknown>[]).map((row) => {
        const deal = Array.isArray(row.deals) ? row.deals[0] : row.deals;
        const dealRecord = deal && typeof deal === "object" ? deal as Record<string, unknown> : {};
        const account = Array.isArray(dealRecord.accounts) ? dealRecord.accounts[0] : dealRecord.accounts;
        const accountName = account && typeof account === "object" ? (account as Record<string, unknown>).canonical_name : null;
        return {
          text: `OVERDUE: ${accountName ? `${accountName}: ` : ""}${String(dealRecord.deal_name || "Deal task")} was due ${String(row.due_date)}`,
          sourceName: dealSource(dealRecord.notes),
          date: day(row.due_date as string | null, digestDate),
          provenance: internalOrSeededProvenance({
            demoSeededDealOps: isDemoSeededDeal(dealRecord.notes),
          }),
        };
      }),
    ],
    venueOpportunities: venueOpportunitiesToDigestLines(venueOpportunities),
    recoveredItemCount: recoveryItems.length,
    includedItemIds,
  };
}

export async function generateSalesIntelDigest(
  mode: DigestMode,
  now = new Date(),
): Promise<GeneratedDigest> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const windowEnd = now.toISOString();
  const digestDate = windowEnd.slice(0, 10);

  if (mode === "scheduled") {
    const existing = await supa
      .from("sales_intel_digests")
      .select("id, digest_date, file_name, markdown, section_counts, item_provenance, included_item_ids")
      .eq("generation_mode", "scheduled")
      .eq("digest_date", digestDate)
      .maybeSingle();
    if (existing.error) throw new Error(`Digest audit lookup failed: ${existing.error.message}`);
    if (existing.data) {
      return {
        id: existing.data.id,
        digestDate: existing.data.digest_date,
        fileName: existing.data.file_name,
        markdown: existing.data.markdown,
        sectionCounts: existing.data.section_counts as Record<string, number>,
        itemProvenance: (existing.data.item_provenance ?? {}) as DigestItemProvenanceBySection,
        includedItemIds: existing.data.included_item_ids ?? [],
        reused: true,
      };
    }
  }

  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const rendered = renderSalesIntelDigest(
    digestDate,
    await collectSalesIntelDigestSections(windowStart, windowEnd),
  );
  const fileName = `sales-intel-digest-${digestDate}.md`;
  const inserted = await supa
    .from("sales_intel_digests")
    .insert({
      digest_date: digestDate,
      generation_mode: mode,
      file_name: fileName,
      markdown: rendered.markdown,
      source_window_start: windowStart,
      source_window_end: windowEnd,
      section_counts: rendered.sectionCounts,
      item_provenance: rendered.itemProvenance,
      included_item_ids: rendered.includedItemIds,
    })
    .select("id")
    .single();
  if (inserted.error) throw new Error(`Digest audit write failed: ${inserted.error.message}`);

  return {
    id: inserted.data.id,
    digestDate,
    fileName,
    markdown: rendered.markdown,
    sectionCounts: rendered.sectionCounts,
    itemProvenance: rendered.itemProvenance,
    includedItemIds: rendered.includedItemIds,
    reused: false,
  };
}
