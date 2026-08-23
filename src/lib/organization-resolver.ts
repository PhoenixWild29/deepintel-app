import type { SupabaseClient } from "@supabase/supabase-js";

export type OrganizationEntityType = "account" | "brand" | "property";

export interface OrganizationCandidate {
  id: string;
  entityType: OrganizationEntityType;
  canonicalName: string;
  aliases: string[];
  evidenceTerms: string[];
}

export interface OrganizationResolutionContext {
  headline: string;
  rawSummary: string;
  sourceName: string;
  queryKey: string;
  queryText: string;
}

export interface OrganizationResolution {
  organization: string | null;
  organizationAlias: string | null;
  modelInvoked: boolean;
  modelAccepted: boolean;
  modelRejected: boolean;
}

export interface OrganizationResolutionMetrics {
  canonical: number;
  unresolved_alias: number;
  not_extracted: number;
  model_invoked: number;
  model_accepted: number;
  model_rejected: number;
  registry_errors: number;
}

export type OrganizationModelDisambiguator = (
  context: OrganizationResolutionContext,
  candidates: readonly OrganizationCandidate[],
) => Promise<unknown>;

const MODEL_CONFIDENCE_THRESHOLD = 0.9;
const MODEL_TIMEOUT_MS = 8_000;

export function normalizeOrganizationName(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .replace(/[,:;\-\s]+$/g, "")
    .trim()
    .toLocaleLowerCase();
}

function compact(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function unique(values: readonly unknown[]): string[] {
  return [...new Set(values.map(compact).filter(Boolean))];
}

function contextText(context: OrganizationResolutionContext): string {
  return [
    context.headline,
    context.rawSummary,
    context.sourceName,
    context.queryKey,
    context.queryText,
  ].map(compact).join("\n");
}

function containsEvidence(haystack: string, needle: string): boolean {
  const normalizedNeedle = normalizeOrganizationName(needle);
  if (normalizedNeedle.length < 3) return false;
  return normalizeOrganizationName(haystack).includes(normalizedNeedle);
}

function collapseEquivalentCandidates(
  candidates: readonly OrganizationCandidate[],
): OrganizationCandidate[] {
  const byName = new Map<string, OrganizationCandidate>();
  for (const candidate of candidates) {
    const key = normalizeOrganizationName(candidate.canonicalName);
    const existing = byName.get(key);
    if (!existing) {
      byName.set(key, { ...candidate, aliases: [...candidate.aliases], evidenceTerms: [...candidate.evidenceTerms] });
      continue;
    }
    existing.aliases = unique([...existing.aliases, ...candidate.aliases]);
    existing.evidenceTerms = unique([...existing.evidenceTerms, ...candidate.evidenceTerms]);
  }
  return [...byName.values()];
}

function candidateMatchesSurface(candidate: OrganizationCandidate, normalizedSurface: string): boolean {
  return normalizeOrganizationName(candidate.canonicalName) === normalizedSurface
    || candidate.aliases.some((alias) => normalizeOrganizationName(alias) === normalizedSurface);
}

function deterministicContextMatch(
  context: OrganizationResolutionContext,
  candidates: readonly OrganizationCandidate[],
): OrganizationCandidate | null {
  const haystack = contextText(context);
  const scored = candidates.map((candidate) => ({
    candidate,
    score: candidate.evidenceTerms.filter((term) => containsEvidence(haystack, term)).length,
  })).sort((a, b) => b.score - a.score);
  if (!scored[0] || scored[0].score < 1) return null;
  if (scored[1] && scored[1].score === scored[0].score) return null;
  return scored[0].candidate;
}

function parseModelChoice(
  value: unknown,
  context: OrganizationResolutionContext,
  candidates: readonly OrganizationCandidate[],
): OrganizationCandidate | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (
    typeof row.candidate_id !== "string"
    || typeof row.confidence !== "number"
    || !Number.isFinite(row.confidence)
    || row.confidence < MODEL_CONFIDENCE_THRESHOLD
    || !Array.isArray(row.evidence_tokens)
    || row.evidence_tokens.length === 0
    || row.evidence_tokens.some((token) => typeof token !== "string" || !compact(token))
  ) return null;
  const candidate = candidates.find((entry) => entry.id === row.candidate_id);
  if (!candidate) return null;
  const haystack = contextText(context);
  if (!(row.evidence_tokens as string[]).every((token) => containsEvidence(haystack, token))) return null;
  return candidate;
}

async function defaultModelDisambiguator(
  context: OrganizationResolutionContext,
  candidates: readonly OrganizationCandidate[],
): Promise<unknown> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  const { claude, MODEL } = await import("@/lib/claude");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MODEL_TIMEOUT_MS);
  try {
    const response = await claude.messages.create({
      model: MODEL,
      max_tokens: 240,
      temperature: 0,
      system: "Select only from the supplied canonical organization candidates. Never invent an organization. Return strict JSON with exactly candidate_id, confidence, and evidence_tokens. Return candidate_id null when the supplied text does not disambiguate the alias.",
      messages: [{
        role: "user",
        content: [
          `headline: ${context.headline}`,
          `summary: ${context.rawSummary}`,
          `source: ${context.sourceName}`,
          `query_key: ${context.queryKey}`,
          `query_text: ${context.queryText}`,
          `candidates: ${JSON.stringify(candidates)}`,
        ].join("\n"),
      }],
    }, { signal: controller.signal });
    const text = response.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("").trim();
    const match = text.match(/\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function resolveCanonicalOrganization(
  surface: string | null,
  context: OrganizationResolutionContext,
  registry: readonly OrganizationCandidate[],
  modelDisambiguator: OrganizationModelDisambiguator = defaultModelDisambiguator,
): Promise<OrganizationResolution> {
  const alias = compact(surface) || null;
  if (!alias) {
    return {
      organization: null,
      organizationAlias: null,
      modelInvoked: false,
      modelAccepted: false,
      modelRejected: false,
    };
  }

  const normalizedSurface = normalizeOrganizationName(alias);
  const matches = collapseEquivalentCandidates(
    registry.filter((candidate) => candidateMatchesSurface(candidate, normalizedSurface)),
  );
  if (matches.length === 1) {
    return {
      organization: matches[0].canonicalName,
      organizationAlias: alias,
      modelInvoked: false,
      modelAccepted: false,
      modelRejected: false,
    };
  }
  if (matches.length === 0) {
    return {
      organization: null,
      organizationAlias: alias,
      modelInvoked: false,
      modelAccepted: false,
      modelRejected: false,
    };
  }

  const deterministic = deterministicContextMatch(context, matches);
  if (deterministic) {
    return {
      organization: deterministic.canonicalName,
      organizationAlias: alias,
      modelInvoked: false,
      modelAccepted: false,
      modelRejected: false,
    };
  }

  const modelValue = await modelDisambiguator(context, matches);
  const modelChoice = parseModelChoice(modelValue, context, matches);
  return {
    organization: modelChoice?.canonicalName ?? null,
    organizationAlias: alias,
    modelInvoked: true,
    modelAccepted: Boolean(modelChoice),
    modelRejected: !modelChoice,
  };
}

export function emptyOrganizationResolutionMetrics(): OrganizationResolutionMetrics {
  return {
    canonical: 0,
    unresolved_alias: 0,
    not_extracted: 0,
    model_invoked: 0,
    model_accepted: 0,
    model_rejected: 0,
    registry_errors: 0,
  };
}

export async function loadOrganizationRegistry(
  supa: SupabaseClient,
): Promise<{ candidates: OrganizationCandidate[]; errors: number }> {
  const candidates: OrganizationCandidate[] = [];
  let errors = 0;
  const tables = await Promise.all([
    supa.from("accounts").select("id, canonical_name, domain, industry, region"),
    supa.from("brands").select("id, canonical_name, aliases, vertical, country, region, public_website, is_deleted"),
    supa.from("properties").select("id, canonical_name, aliases, property_kind, sport_category, geography, public_website, is_deleted"),
  ]);

  const [accounts, brands, properties] = tables;
  if (accounts.error) errors += 1;
  else for (const raw of accounts.data ?? []) {
    const row = raw as Record<string, unknown>;
    candidates.push({
      id: `account:${String(row.id)}`,
      entityType: "account",
      canonicalName: compact(row.canonical_name),
      aliases: [],
      evidenceTerms: unique([row.domain, row.industry, row.region]),
    });
  }
  if (brands.error) errors += 1;
  else for (const raw of brands.data ?? []) {
    const row = raw as Record<string, unknown>;
    if (row.is_deleted === true) continue;
    candidates.push({
      id: `brand:${String(row.id)}`,
      entityType: "brand",
      canonicalName: compact(row.canonical_name),
      aliases: Array.isArray(row.aliases) ? unique(row.aliases) : [],
      evidenceTerms: unique([row.vertical, row.country, row.region, row.public_website]),
    });
  }
  if (properties.error) errors += 1;
  else for (const raw of properties.data ?? []) {
    const row = raw as Record<string, unknown>;
    if (row.is_deleted === true) continue;
    candidates.push({
      id: `property:${String(row.id)}`,
      entityType: "property",
      canonicalName: compact(row.canonical_name),
      aliases: Array.isArray(row.aliases) ? unique(row.aliases) : [],
      evidenceTerms: unique([row.property_kind, row.sport_category, row.geography, row.public_website]),
    });
  }
  return { candidates: candidates.filter((candidate) => Boolean(candidate.canonicalName)), errors };
}

export function addResolutionMetric(
  metrics: OrganizationResolutionMetrics,
  resolution: OrganizationResolution,
): void {
  if (resolution.organization) metrics.canonical += 1;
  else if (resolution.organizationAlias) metrics.unresolved_alias += 1;
  else metrics.not_extracted += 1;
  if (resolution.modelInvoked) metrics.model_invoked += 1;
  if (resolution.modelAccepted) metrics.model_accepted += 1;
  if (resolution.modelRejected) metrics.model_rejected += 1;
}
