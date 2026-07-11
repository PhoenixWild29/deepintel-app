export type CitedDigestLine = {
  text: string;
  sourceName: string;
  date: string;
};

export type DigestSections = {
  topItems: CitedDigestLine[];
  sponsorships: CitedDigestLine[];
  renewals: CitedDigestLine[];
  venueOpportunities?: CitedDigestLine[];
};

export type GeneratedDigest = {
  id: string;
  digestDate: string;
  fileName: string;
  markdown: string;
  sectionCounts: Record<string, number>;
  reused: boolean;
};

type DigestMode = "scheduled" | "on_demand";

const SALES_PERSONAS = ["steve", "dave", "sarah"];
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
  return `- ${entry.text} — Source: ${entry.sourceName}; Date: ${entry.date}`;
}

function renderSection(title: string, entries: CitedDigestLine[], empty: CitedDigestLine): string[] {
  return [`## ${title}`, "", ...(entries.length ? entries.map(line) : [line(empty)]), ""];
}

export function renderSalesIntelDigest(
  digestDate: string,
  sections: DigestSections,
): { markdown: string; sectionCounts: Record<string, number> } {
  const dependencyLine = (text: string): CitedDigestLine => ({
    text,
    sourceName: "DeepIntel dependency registry",
    date: digestDate,
  });

  const rows = [
    "# Daily Sales Intelligence Digest",
    "",
    `Generated for ${digestDate}. File output only; no delivery or send action was performed.`,
    "",
    ...renderSection(
      "Top items by severity for sales personas",
      sections.topItems,
      dependencyLine("No qualifying sales-persona items were found in the source window."),
    ),
    ...renderSection(
      "New sponsorship detections",
      sections.sponsorships,
      dependencyLine("No new sponsorship detections were found in the source window."),
    ),
    ...renderSection(
      "Hot leads",
      [dependencyLine("pending buy-signals document")],
      dependencyLine("pending buy-signals document"),
    ),
    ...renderSection(
      "Renewals due and overdue",
      sections.renewals,
      dependencyLine("No renewals due or overdue were found."),
    ),
    ...renderSection(
      "Venue opportunities",
      sections.venueOpportunities ?? [],
      dependencyLine(
        sections.venueOpportunities === undefined
          ? "pending Workstream F venue-opportunity query"
          : "No reviewed venue opportunities were found.",
      ),
    ),
  ];

  return {
    markdown: `${rows.join("\n").trim()}\n`,
    sectionCounts: {
      top_items: sections.topItems.length,
      sponsorship_detections: sections.sponsorships.length,
      hot_leads: 0,
      renewals: sections.renewals.length,
      venue_opportunities: sections.venueOpportunities?.length ?? 0,
    },
  };
}

async function collectSections(windowStart: string, windowEnd: string): Promise<DigestSections> {
  const { getServiceClient } = await import("@/lib/supabase");
  const { getVenueOpportunities, venueOpportunitiesToDigestLines } = await import("@/lib/venue-opportunities");
  const supa = getServiceClient();
  const digestDate = windowEnd.slice(0, 10);

  const [itemsResult, detectionsResult, renewalsResult, tasksResult, venueOpportunities] = await Promise.all([
    supa
      .from("items")
      .select("id, headline, severity, source, source_name, published_at, url, persona_relevance")
      .gte("published_at", windowStart)
      .lte("published_at", windowEnd)
      .overlaps("persona_relevance", SALES_PERSONAS)
      .limit(50),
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
    getVenueOpportunities(),
  ]);

  for (const result of [itemsResult, detectionsResult, renewalsResult, tasksResult]) {
    if (result.error) throw new Error(`Digest query failed: ${result.error.message}`);
  }

  const items = ((itemsResult.data ?? []) as Record<string, unknown>[])
    .sort((a, b) => {
      const severity = (SEVERITY_ORDER[String(a.severity)] ?? 99) - (SEVERITY_ORDER[String(b.severity)] ?? 99);
      if (severity) return severity;
      return String(b.published_at ?? "").localeCompare(String(a.published_at ?? ""));
    })
    .slice(0, 10);

  const itemIds = ((detectionsResult.data ?? []) as Record<string, unknown>[])
    .map((row) => row.source_item_id)
    .filter((id): id is string => typeof id === "string");
  const detectionItems = new Map<string, Record<string, unknown>>();
  if (itemIds.length) {
    const result = await supa
      .from("items")
      .select("id, headline, source, source_name, published_at")
      .in("id", itemIds);
    if (result.error) throw new Error(`Digest detection source query failed: ${result.error.message}`);
    for (const item of (result.data ?? []) as Record<string, unknown>[]) detectionItems.set(String(item.id), item);
  }

  return {
    topItems: items.map((item) => ({
      text: `[${String(item.severity).toUpperCase()}] ${String(item.headline)}`,
      sourceName: String(item.source_name || item.source || "Unknown source"),
      date: day(item.published_at as string | null, digestDate),
    })),
    sponsorships: ((detectionsResult.data ?? []) as Record<string, unknown>[]).map((row) => {
      const sourceItem = detectionItems.get(String(row.source_item_id)) ?? {};
      const entities = [row.candidate_new_brand_name, row.candidate_new_property_name].filter(Boolean).join(" × ");
      return {
        text: entities || String(sourceItem.headline || "Sponsorship event awaiting entity review"),
        sourceName: String(sourceItem.source_name || sourceItem.source || "DeepIntel sponsorship resolver"),
        date: day(sourceItem.published_at as string | null, day(row.created_at as string | null, digestDate)),
      };
    }),
    renewals: [
      ...((renewalsResult.data ?? []) as Record<string, unknown>[]).map((row) => {
        const account = Array.isArray(row.accounts) ? row.accounts[0] : row.accounts;
        const accountName = account && typeof account === "object" ? (account as Record<string, unknown>).canonical_name : null;
        return {
          text: `${accountName ? `${accountName}: ` : ""}${String(row.deal_name)} renewal target ${String(row.renewal_target_date)}`,
          sourceName: String(row.notes || "DeepIntel Deal Ops"),
          date: day(row.renewal_target_date as string | null, digestDate),
        };
      }),
      ...((tasksResult.data ?? []) as Record<string, unknown>[]).map((row) => {
        const deal = Array.isArray(row.deals) ? row.deals[0] : row.deals;
        const dealRecord = deal && typeof deal === "object" ? deal as Record<string, unknown> : {};
        const account = Array.isArray(dealRecord.accounts) ? dealRecord.accounts[0] : dealRecord.accounts;
        const accountName = account && typeof account === "object" ? (account as Record<string, unknown>).canonical_name : null;
        return {
          text: `OVERDUE: ${accountName ? `${accountName}: ` : ""}${String(dealRecord.deal_name || "Deal task")} was due ${String(row.due_date)}`,
          sourceName: String(dealRecord.notes || row.source || "DeepIntel Deal Ops"),
          date: day(row.due_date as string | null, digestDate),
        };
      }),
    ],
    venueOpportunities: venueOpportunitiesToDigestLines(venueOpportunities),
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
      .select("id, digest_date, file_name, markdown, section_counts")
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
        reused: true,
      };
    }
  }

  const windowStart = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const rendered = renderSalesIntelDigest(digestDate, await collectSections(windowStart, windowEnd));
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
    reused: false,
  };
}
