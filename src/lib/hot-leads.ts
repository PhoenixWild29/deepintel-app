import { canonicalDigestPublicUrl, digestPublicUrlSuffix } from "@/lib/digest-public-url";

export type HotLeadSeverity = "high" | "medium" | "low";

export interface HotLeadInput {
  signal_type: string;
  organization: string | null;
  organization_alias?: string | null;
  what_happened: string;
  source_name: string;
  source_url: string;
  published_at: string;
  created_at?: string | null;
}

export interface HotLeadSignal {
  signalType: string;
  whatHappened: string;
  sourceName: string;
  sourceUrl: string;
  publishedAt: string;
  severity: HotLeadSeverity;
  organizationAlias: string | null;
}

export interface HotLeadGroup {
  organization: string;
  canonicalOrganization: string | null;
  isCanonical: boolean;
  signals: HotLeadSignal[];
}

export const HOT_LEAD_SIGNAL_SEVERITY: Readonly<Record<string, HotLeadSeverity>> = {
  budget_increase: "high",
  agency_change: "high",
  venue_project: "high",
  executive_move: "medium",
  product_launch: "medium",
  expansion: "medium",
  filing_mention: "low",
};

const SEVERITY_RANK: Record<HotLeadSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function normalizeHotLeadSourceUrl(value: string): string {
  return canonicalDigestPublicUrl(value);
}

function timestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function severityFor(signalType: string): HotLeadSeverity {
  return HOT_LEAD_SIGNAL_SEVERITY[signalType] ?? "low";
}

function compareSignals(a: HotLeadSignal, b: HotLeadSignal): number {
  const recency = timestamp(b.publishedAt) - timestamp(a.publishedAt);
  if (recency) return recency;
  const severity = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  if (severity) return severity;
  const type = a.signalType.localeCompare(b.signalType);
  return type || a.whatHappened.localeCompare(b.whatHappened);
}

export function buildHotLeadGroups(
  rows: readonly HotLeadInput[],
  sponsorshipSourceUrls: ReadonlySet<string> = new Set(),
): HotLeadGroup[] {
  const sponsorshipUrls = new Set(
    [...sponsorshipSourceUrls].map(normalizeHotLeadSourceUrl).filter(Boolean),
  );
  const groups = new Map<string, HotLeadGroup>();

  for (const row of rows) {
    const canonicalOrganization = row.organization?.trim() || null;
    const organizationAlias = row.organization_alias?.trim() || null;
    const organization = canonicalOrganization || organizationAlias;
    if (!organization) continue;
    const sourceUrl = normalizeHotLeadSourceUrl(row.source_url);
    if (sourceUrl && sponsorshipUrls.has(sourceUrl)) continue;

    const isCanonical = Boolean(canonicalOrganization);
    const key = `${isCanonical ? "canonical" : "unresolved-alias"}:${organization.toLocaleLowerCase()}`;
    const group = groups.get(key) ?? {
      organization,
      canonicalOrganization,
      isCanonical,
      signals: [],
    };
    group.signals.push({
      signalType: row.signal_type,
      whatHappened: row.what_happened,
      sourceName: row.source_name,
      sourceUrl,
      publishedAt: row.published_at || row.created_at || "",
      severity: severityFor(row.signal_type),
      organizationAlias,
    });
    groups.set(key, group);
  }

  const result = [...groups.values()];
  for (const group of result) group.signals.sort(compareSignals);
  return result.sort((a, b) => {
    const first = compareSignals(a.signals[0], b.signals[0]);
    return first || a.organization.localeCompare(b.organization);
  });
}

function day(value: string, fallback: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed.toISOString().slice(0, 10);
}

export function renderHotLeadsBlock(
  digestDate: string,
  groups: readonly HotLeadGroup[],
): string[] {
  const rows = ["## Hot leads", ""];
  if (!groups.length) {
    rows.push(
      `- No resolved-organization buy signals in this window. - Source: DeepIntel digest window; Date: ${digestDate}`,
      "",
    );
    return rows;
  }

  for (const group of groups) {
    rows.push(group.isCanonical
      ? `**Organization: ${group.organization}**`
      : `**Unresolved organization alias (not canonical): ${group.organization}**`);
    for (const signal of group.signals) {
      const alias = group.isCanonical
        && signal.organizationAlias
        && signal.organizationAlias.toLocaleLowerCase() !== group.organization.toLocaleLowerCase()
        ? ` | Extracted surface form: ${signal.organizationAlias}`
        : "";
      rows.push(
        `  - [${signal.signalType}] ${signal.whatHappened}${alias} - Source: ${signal.sourceName}; Date: ${day(signal.publishedAt, digestDate)}${digestPublicUrlSuffix(signal.sourceUrl)}`,
      );
    }
  }
  rows.push("");
  return rows;
}

export function hotLeadCount(groups: readonly HotLeadGroup[]): number {
  return groups.reduce((total, group) => total + group.signals.length, 0);
}
