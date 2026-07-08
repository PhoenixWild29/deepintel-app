// Relationship resolver - Order 6 P6-2.
//
// Runs after the item reasoner and sponsorship resolver. It uses a
// heuristic-first pass to identify public people / relationship claims, queues
// every new candidate for admin review, and never writes canonical
// account_people or relationships rows directly.

import { createHash, randomUUID } from "node:crypto";
import { claude, MODEL, SYSTEM_PROMPT } from "./claude";
import { getServiceClient } from "./supabase";
import type {
  PersonSeniority,
  RelationshipConfidenceBand,
  RelationshipKind,
  SourceCategory,
} from "@/types";

type ServiceClient = ReturnType<typeof getServiceClient>;

const HEURISTIC_HIGH_CONFIDENCE = 0.9;
const LLM_TIMEOUT_MS = 20_000;
const LLM_MAX_TOKENS = 700;
const LLM_TEMPERATURE = 0;
const MAX_LLM_CALLS_PER_BATCH = 5;
const EVIDENCE_MAX_CHARS = 300;

const ALLOWED_AUTOMATED_SENIORITIES: ReadonlySet<PersonSeniority> =
  new Set<PersonSeniority>([
    "c_suite",
    "evp_svp",
    "vp",
    "director",
    "board",
    "advisor",
  ]);

const UNDIRECTED_RELATIONSHIP_KINDS: ReadonlySet<RelationshipKind> =
  new Set<RelationshipKind>([
    "worked_with",
    "former_colleague",
    "board_overlap",
    "public_event_overlap",
  ]);

/**
 * LOCKED VERBATIM TO Spec_Order_6_People_Relationship_Intelligence.md section
 * 2.5, blockquote body with the leading "> " markers removed.
 */
export const RELATIONSHIP_RESOLVER_VERBATIM_SYSTEM_PROMPT = `You are the SportsBiz Relationship Resolver. You read one prospect signal, a candidate set of existing account_people rows, candidate Brand / Account / Property rows, and source evidence snippets gathered by deterministic search. Your job is to decide whether the evidence supports a named decision-maker match and/or a public relationship edge. Return structured JSON only.

Hard rules:

- Output is a JSON object with the exact shape: \`{ "person_match": { "person_id": "<id or null>", "candidate_name": "<name or null>", "confidence": 0..1, "confidence_band": "high" | "medium" | "low" | "refuse", "rationale": "<one sentence>", "source_url": "<url or null>" }, "relationship_edge": { "relationship_kind": "<kind or null>", "subject_person_id": "<id or null>", "object_person_id": "<id or null>", "object_account_id": "<id or null>", "object_brand_id": "<id or null>", "object_property_id": "<id or null>", "confidence": 0..1, "confidence_band": "high" | "medium" | "low" | "refuse", "rationale": "<one sentence>", "source_url": "<url or null>", "evidence_quote": "<short quote or null>" }, "refusal_reason": "<reason or null>" }\`. No prose outside the JSON.
- Use only the provided source evidence snippets and candidate rows. Do not use training-data memory, general web knowledge, or assumptions about a person's network.
- A high-confidence person match requires an exact or alias name match plus at least one corroborating public fact from the evidence, such as employer, title, role, public profile URL, or source account. High confidence is 0.85 to 1.0.
- Medium confidence is 0.70 to 0.84 and means the evidence probably refers to the candidate but needs admin review before any canonical write.
- Low confidence is below 0.70 and must be queued for review or refused; it must never auto-write canonical \`account_people\` or \`relationships\`.
- Return \`confidence_band: "refuse"\` and set \`refusal_reason\` when the evidence does not explicitly name the person, does not name the relationship, names multiple plausible people, conflicts across sources, relies on private or non-public information, asks you to infer a relationship from shared geography or school alone, or would require guessing contact details.
- Do not infer relationships that are not present in the source data. A shared employer, school, conference, agency, city, board, or property is not a relationship unless the source explicitly states the relevant role or connection.
- For person-company edges, the source must explicitly support the person's role at the company, brand, account, or property. Do not convert a sponsorship between a Brand and Property into a relationship between two people unless the source names the people and their roles.
- For person-person edges, the source must explicitly support the connection between the named people. Do not infer that two executives know each other because they worked at the same company unless the source says they overlapped in a role, worked together, reported to each other, served on the same board, appeared together, or had another stated connection.
- Evidence must be public or explicitly admin-curated CRM context. Do not output private emails, phone numbers, home addresses, personal social handles, family relationships, or any sensitive personal information.
- The \`rationale\` must cite exact tokens from the provided evidence. Generic rationales like "same company" or "likely decision-maker" are not acceptable.
- Never invent IDs. If none of the provided candidates fits, return null IDs and explain the refusal or low-confidence rationale.`;

const RELATIONSHIP_RESOLVER_TASK_SCOPING_BLOCK = `Task scoping (additive; does not override the locked section 2.5 block above):

- The next user message contains one prospect signal, existing people candidates, account candidates, brand candidates, property candidates, and evidence snippets.
- IDs in those candidate lists are the only IDs you may return. Use null when the evidence does not support one of those IDs.
- Output exactly one JSON object matching the section 2.5 shape. No code fence, preamble, explanation, or trailing text. The first character must be "{" and the last must be "}".`;

interface ItemRow {
  id: string;
  headline: string;
  ai_summary: string | null;
  raw_summary: string | null;
  source: string | null;
  source_name: string | null;
  source_category: SourceCategory;
  url: string;
  published_at: string | null;
}

interface AccountLinkRow {
  item_id: string;
  account_id: string;
}

interface AccountRow {
  id: string;
  canonical_name: string;
  domain: string | null;
}

interface BrandRow {
  id: string;
  canonical_name: string;
  aliases: string[];
  account_id: string | null;
}

interface PropertyRow {
  id: string;
  canonical_name: string;
  aliases: string[];
}

interface AccountPersonRow {
  id: string;
  account_id: string;
  full_name: string;
  title: string | null;
  linkedin_url: string | null;
  normalized_full_name: string | null;
  aliases: string[] | null;
  current_title: string | null;
  seniority: PersonSeniority | null;
  profile_status: string | null;
  is_deleted: boolean | null;
}

interface QueueDedupRow {
  source_item_id: string | null;
  source_hash: string | null;
  candidate_person_id: string | null;
  candidate_full_name: string | null;
  candidate_relationship_kind: RelationshipKind | null;
  candidate_object_person_id: string | null;
  candidate_object_account_id: string | null;
  candidate_object_brand_id: string | null;
  candidate_object_property_id: string | null;
}

interface QueueInsertRow {
  source_item_id: string;
  candidate_brand_id: string | null;
  candidate_account_id: string | null;
  candidate_person_id: string | null;
  candidate_full_name: string | null;
  candidate_title: string | null;
  candidate_account_person_account_id: string | null;
  candidate_linkedin_url: string | null;
  candidate_public_profile_url: string | null;
  candidate_profile_claims: Record<string, unknown>;
  candidate_person_confidence: number | null;
  candidate_subject_person_id: string | null;
  candidate_object_person_id: string | null;
  candidate_object_account_id: string | null;
  candidate_object_brand_id: string | null;
  candidate_object_property_id: string | null;
  candidate_relationship_kind: RelationshipKind | null;
  candidate_evidence_snippet: string | null;
  candidate_relationship_confidence: number | null;
  source_url: string;
  source_label: string;
  source_published_at: string | null;
  source_accessed_at: string;
  source_hash: string;
  resolver_used_llm: boolean;
  llm_rationale: string | null;
  refusal_reason: string | null;
  candidate_ids_considered: unknown[];
  confidence_band: RelationshipConfidenceBand | null;
  resolver_correlation_id: string;
  review_status: "pending";
}

interface ExistingPersonCandidate {
  person: AccountPersonRow;
  match_text: string;
  confidence: number;
}

interface ParsedPersonCandidate {
  full_name: string;
  title: string | null;
  seniority: PersonSeniority | null;
  relationship_kind: RelationshipKind | null;
  confidence: number;
}

interface LlmRelationshipResult {
  status: "ok" | "timeout" | "parse_error" | "error";
  person_id: string | null;
  candidate_name: string | null;
  person_confidence: number;
  person_confidence_band: RelationshipConfidenceBand;
  person_rationale: string | null;
  relationship_kind: RelationshipKind | null;
  subject_person_id: string | null;
  object_person_id: string | null;
  object_account_id: string | null;
  object_brand_id: string | null;
  object_property_id: string | null;
  relationship_confidence: number;
  relationship_confidence_band: RelationshipConfidenceBand;
  relationship_rationale: string | null;
  evidence_quote: string | null;
  refusal_reason: string | null;
}

export interface RelationshipResolverStats {
  scanned: number;
  skipped_personless: number;
  skipped_seniority: number;
  skipped_existing_queue: number;
  audit_only_matches: number;
  queued_pending: number;
  llm_invoked: number;
  llm_failures: number;
  errors: number;
  confidence_band_histogram: Record<RelationshipConfidenceBand, number>;
  correlation_id: string;
}

export function normalizePersonName(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizeUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.replace(/\/+$/, "").toLowerCase();
}

function clip(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return null;
  return normalized.length > max ? normalized.slice(0, max) : normalized;
}

function clampConfidence(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function confidenceBand(value: number): RelationshipConfidenceBand {
  if (value >= 0.85) return "high";
  if (value >= 0.7) return "medium";
  if (value > 0) return "low";
  return "refuse";
}

function sourceHashForItem(item: ItemRow): string {
  return createHash("sha256")
    .update([item.id, item.url, item.headline, item.published_at ?? ""].join("|"))
    .digest("hex");
}

function evidenceForItem(item: ItemRow): string {
  return clip([item.headline, item.ai_summary, item.raw_summary].filter(Boolean).join(" "), EVIDENCE_MAX_CHARS) ?? item.headline.slice(0, EVIDENCE_MAX_CHARS);
}

function itemHaystack(item: ItemRow): string {
  return [item.headline, item.ai_summary, item.raw_summary].filter(Boolean).join("\n");
}

function sourceLabelForItem(item: ItemRow): string {
  return clip(item.source_name ?? item.source ?? "source item", 120) ?? "source item";
}

function buildNameMatcher(name: string): RegExp | null {
  const normalized = name.trim();
  if (!normalized) return null;
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}([^A-Za-z0-9]|$)`, "i");
}

function matchExistingPeople(
  haystack: string,
  people: AccountPersonRow[]
): ExistingPersonCandidate[] {
  const hits: ExistingPersonCandidate[] = [];
  for (const person of people) {
    if (person.is_deleted || person.profile_status !== "canonical") continue;
    const fullNameMatcher = buildNameMatcher(person.full_name);
    if (fullNameMatcher?.test(haystack)) {
      hits.push({ person, match_text: person.full_name, confidence: 0.95 });
      continue;
    }
    for (const alias of person.aliases ?? []) {
      const matcher = buildNameMatcher(alias);
      if (matcher?.test(haystack)) {
        hits.push({ person, match_text: alias, confidence: 0.9 });
        break;
      }
    }
  }
  hits.sort(
    (a, b) =>
      b.confidence - a.confidence ||
      b.match_text.length - a.match_text.length ||
      a.person.id.localeCompare(b.person.id)
  );
  return hits;
}

function profileUrlMatches(haystack: string, person: AccountPersonRow): boolean {
  const normalized = normalizeUrl(person.linkedin_url);
  return !!normalized && (normalizeUrl(haystack)?.includes(normalized) ?? false);
}

function matchPeopleByProfileUrl(
  haystack: string,
  people: AccountPersonRow[]
): ExistingPersonCandidate[] {
  const matches = people
    .filter((person) => person.profile_status === "canonical" && profileUrlMatches(haystack, person))
    .map((person) => ({ person, match_text: person.linkedin_url ?? person.full_name, confidence: 0.95 }));
  return matches;
}

function parseSeniority(title: string | null): PersonSeniority | null {
  const t = (title ?? "").toLowerCase();
  if (/\b(evp|executive vice president|svp|senior vice president)\b/.test(t)) return "evp_svp";
  if (/\b(vp|vice president)\b/.test(t)) return "vp";
  if (/\b(chief|cmo|ceo|cfo|coo|cto|cio|cdo|president)\b/.test(t)) return "c_suite";
  if (/\b(head of|director)\b/.test(t)) return "director";
  if (/\b(board|director on the board)\b/.test(t)) return "board";
  if (/\badvisor\b/.test(t)) return "advisor";
  if (/\bmanager\b/.test(t)) return "manager";
  if (/\b(contractor|consultant)\b/.test(t)) return "contractor";
  return null;
}

function relationshipKindFromTitle(title: string | null): RelationshipKind | null {
  const t = (title ?? "").toLowerCase();
  if (/\b(board|board member|director on the board)\b/.test(t)) return "board_member";
  if (/\badvisor\b/.test(t)) return "advisor";
  if (/\bagency of record|aor\b/.test(t)) return "agency_of_record_contact";
  if (/\binvestor\b/.test(t)) return "investor";
  if (/\bspokesperson\b/.test(t)) return "public_spokesperson";
  if (/\b(contractor|consultant)\b/.test(t)) return "contractor";
  if (/\b(chief|cmo|svp|senior vice president|vp|vice president|head of|director)\b/.test(t)) {
    return "decision_maker_for";
  }
  return null;
}

function extractNamedPeople(text: string): ParsedPersonCandidate[] {
  const titlePattern =
    "(Chief Marketing Officer|CMO|SVP Partnerships|Senior Vice President(?: of)? Partnerships|VP Partnerships|Vice President(?: of)? Partnerships|Head of Sponsorships|Director(?: of)? Partnerships|Board Member|Advisor|Marketing Manager|Partnerships Manager|Contractor|Consultant)";
  const namePattern =
    "([A-Z][A-Za-z'.-]+\\s+[A-Z][A-Za-z'.-]+(?:\\s+(?!Chief|CMO|SVP|Senior|VP|Vice|Head|Director|Board|Advisor|Marketing|Partnerships|Contractor|Consultant)[A-Z][A-Za-z'.-]+){0,2})";
  const patterns = [
    new RegExp(`\\b${namePattern}\\b,?\\s+(?:as\\s+|the\\s+)?${titlePattern}`, "g"),
    new RegExp(`\\b${titlePattern}\\s+([A-Z][A-Za-z'.-]+(?:\\s+[A-Z][A-Za-z'.-]+){1,3})\\b`, "g"),
  ];
  const seen = new Set<string>();
  const candidates: ParsedPersonCandidate[] = [];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const firstCapture = match[1] ?? "";
      const secondCapture = match[2] ?? "";
      const firstIsTitle = new RegExp(`^${titlePattern}$`, "i").test(firstCapture);
      const fullName = firstIsTitle ? secondCapture : firstCapture;
      const title = firstIsTitle ? firstCapture : secondCapture;
      const normalized = normalizePersonName(fullName);
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      const seniority = parseSeniority(title);
      candidates.push({
        full_name: fullName.trim(),
        title: title.trim(),
        seniority,
        relationship_kind: relationshipKindFromTitle(title),
        confidence: seniority ? 0.88 : 0.72,
      });
    }
  }
  return candidates;
}

function directionForRelationshipKind(kind: RelationshipKind): "directed" | "undirected" {
  return UNDIRECTED_RELATIONSHIP_KINDS.has(kind) ? "undirected" : "directed";
}

function candidateIdentity(row: QueueInsertRow | QueueDedupRow): string {
  const candidateName =
    "candidate_full_name" in row && row.candidate_full_name
      ? normalizePersonName(row.candidate_full_name)
      : "";
  return [
    row.source_item_id ?? "",
    row.source_hash ?? "",
    row.candidate_person_id ?? candidateName,
    row.candidate_relationship_kind ?? "",
    row.candidate_object_person_id ?? "",
    row.candidate_object_account_id ?? "",
    row.candidate_object_brand_id ?? "",
    row.candidate_object_property_id ?? "",
  ].join("|");
}

function emptyLlmResult(status: LlmRelationshipResult["status"]): LlmRelationshipResult {
  return {
    status,
    person_id: null,
    candidate_name: null,
    person_confidence: 0,
    person_confidence_band: "refuse",
    person_rationale: null,
    relationship_kind: null,
    subject_person_id: null,
    object_person_id: null,
    object_account_id: null,
    object_brand_id: null,
    object_property_id: null,
    relationship_confidence: 0,
    relationship_confidence_band: "refuse",
    relationship_rationale: null,
    evidence_quote: null,
    refusal_reason: status,
  };
}

function validateNullableId(value: unknown, allowed: Set<string>): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" && allowed.has(value) ? value : null;
}

function parseSingleObjectTarget(
  edge: Record<string, unknown>,
  ids: {
    people: Set<string>;
    accounts: Set<string>;
    brands: Set<string>;
    properties: Set<string>;
  }
): Pick<
  LlmRelationshipResult,
  "object_person_id" | "object_account_id" | "object_brand_id" | "object_property_id"
> {
  const objectPersonId = validateNullableId(edge.object_person_id, ids.people);
  const objectAccountId = validateNullableId(edge.object_account_id, ids.accounts);
  const objectBrandId = validateNullableId(edge.object_brand_id, ids.brands);
  const objectPropertyId = validateNullableId(edge.object_property_id, ids.properties);

  if (objectPersonId) {
    return {
      object_person_id: objectPersonId,
      object_account_id: null,
      object_brand_id: null,
      object_property_id: null,
    };
  }
  if (objectAccountId) {
    return {
      object_person_id: null,
      object_account_id: objectAccountId,
      object_brand_id: null,
      object_property_id: null,
    };
  }
  if (objectBrandId) {
    return {
      object_person_id: null,
      object_account_id: null,
      object_brand_id: objectBrandId,
      object_property_id: null,
    };
  }
  if (objectPropertyId) {
    return {
      object_person_id: null,
      object_account_id: null,
      object_brand_id: null,
      object_property_id: objectPropertyId,
    };
  }
  return {
    object_person_id: null,
    object_account_id: null,
    object_brand_id: null,
    object_property_id: null,
  };
}

function parseLlmResponse(
  text: string,
  ids: {
    people: Set<string>;
    accounts: Set<string>;
    brands: Set<string>;
    properties: Set<string>;
  }
): LlmRelationshipResult {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed[0] !== "{" || trimmed[trimmed.length - 1] !== "}") {
    return emptyLlmResult("parse_error");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return emptyLlmResult("parse_error");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return emptyLlmResult("parse_error");
  }
  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.person_match !== "object" ||
    obj.person_match === null ||
    Array.isArray(obj.person_match) ||
    typeof obj.relationship_edge !== "object" ||
    obj.relationship_edge === null ||
    Array.isArray(obj.relationship_edge)
  ) {
    return emptyLlmResult("parse_error");
  }

  const person = obj.person_match as Record<string, unknown>;
  const edge = obj.relationship_edge as Record<string, unknown>;
  const edgeKind =
    typeof edge.relationship_kind === "string" && isRelationshipKind(edge.relationship_kind)
      ? edge.relationship_kind
      : null;
  const personConfidence = clampConfidence(person.confidence);
  const edgeConfidence = clampConfidence(edge.confidence);
  const objectTarget = parseSingleObjectTarget(edge, ids);

  return {
    status: "ok",
    person_id: validateNullableId(person.person_id, ids.people),
    candidate_name: typeof person.candidate_name === "string" ? clip(person.candidate_name, 160) : null,
    person_confidence: personConfidence,
    person_confidence_band: isConfidenceBand(person.confidence_band)
      ? person.confidence_band
      : confidenceBand(personConfidence),
    person_rationale: typeof person.rationale === "string" ? clip(person.rationale, 600) : null,
    relationship_kind: edgeKind,
    subject_person_id: validateNullableId(edge.subject_person_id, ids.people),
    object_person_id: objectTarget.object_person_id,
    object_account_id: objectTarget.object_account_id,
    object_brand_id: objectTarget.object_brand_id,
    object_property_id: objectTarget.object_property_id,
    relationship_confidence: edgeConfidence,
    relationship_confidence_band: isConfidenceBand(edge.confidence_band)
      ? edge.confidence_band
      : confidenceBand(edgeConfidence),
    relationship_rationale: typeof edge.rationale === "string" ? clip(edge.rationale, 600) : null,
    evidence_quote: typeof edge.evidence_quote === "string" ? clip(edge.evidence_quote, EVIDENCE_MAX_CHARS) : null,
    refusal_reason: typeof obj.refusal_reason === "string" ? clip(obj.refusal_reason, 400) : null,
  };
}

function isConfidenceBand(value: unknown): value is RelationshipConfidenceBand {
  return value === "high" || value === "medium" || value === "low" || value === "refuse";
}

function isRelationshipKind(value: string): value is RelationshipKind {
  return [
    "worked_with",
    "reports_to",
    "former_colleague",
    "board_overlap",
    "advisor_to",
    "introduced_by",
    "public_event_overlap",
    "current_employee",
    "former_employee",
    "board_member",
    "advisor",
    "contractor",
    "agency_of_record_contact",
    "investor",
    "public_spokesperson",
    "decision_maker_for",
  ].includes(value);
}

function buildLlmUserPrompt(args: {
  item: ItemRow;
  people: AccountPersonRow[];
  accounts: AccountRow[];
  brands: BrandRow[];
  properties: PropertyRow[];
  evidence: string;
}): string {
  const peopleBlock = args.people
    .map(
      (p) =>
        `- id: ${p.id}\n  full_name: ${p.full_name}\n  title: ${p.current_title ?? p.title ?? ""}\n  account_id: ${p.account_id}\n  aliases: ${JSON.stringify(p.aliases ?? [])}`
    )
    .join("\n");
  const accountBlock = args.accounts
    .map((a) => `- id: ${a.id}\n  canonical_name: ${a.canonical_name}\n  domain: ${a.domain ?? ""}`)
    .join("\n");
  const brandBlock = args.brands
    .map((b) => `- id: ${b.id}\n  canonical_name: ${b.canonical_name}\n  account_id: ${b.account_id ?? ""}\n  aliases: ${JSON.stringify(b.aliases ?? [])}`)
    .join("\n");
  const propertyBlock = args.properties
    .map((p) => `- id: ${p.id}\n  canonical_name: ${p.canonical_name}\n  aliases: ${JSON.stringify(p.aliases ?? [])}`)
    .join("\n");
  return [
    "PROSPECT_SIGNAL:",
    `headline: ${args.item.headline}`,
    `ai_summary: ${args.item.ai_summary ?? ""}`,
    `raw_summary: ${args.item.raw_summary ?? ""}`,
    `source_name: ${args.item.source_name ?? ""}`,
    `source_category: ${args.item.source_category}`,
    `published_at: ${args.item.published_at ?? ""}`,
    `source_url: ${args.item.url}`,
    "",
    "EXISTING_PEOPLE_CANDIDATES:",
    peopleBlock || "(none)",
    "",
    "ACCOUNT_CANDIDATES:",
    accountBlock || "(none)",
    "",
    "BRAND_CANDIDATES:",
    brandBlock || "(none)",
    "",
    "PROPERTY_CANDIDATES:",
    propertyBlock || "(none)",
    "",
    "EVIDENCE_SNIPPET:",
    args.evidence,
    "",
    "Emit the relationship resolver JSON object now.",
  ].join("\n");
}

async function callRelationshipLlm(args: {
  item: ItemRow;
  people: AccountPersonRow[];
  accounts: AccountRow[];
  brands: BrandRow[];
  properties: PropertyRow[];
  evidence: string;
}): Promise<LlmRelationshipResult> {
  const abortController = new AbortController();
  const timeoutHandle = setTimeout(() => abortController.abort(), LLM_TIMEOUT_MS);
  const ids = {
    people: new Set(args.people.map((p) => p.id)),
    accounts: new Set(args.accounts.map((a) => a.id)),
    brands: new Set(args.brands.map((b) => b.id)),
    properties: new Set(args.properties.map((p) => p.id)),
  };

  try {
    const response = await claude.messages.create(
      {
        model: MODEL,
        max_tokens: LLM_MAX_TOKENS,
        temperature: LLM_TEMPERATURE,
        system: [
          { type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } },
          { type: "text", text: RELATIONSHIP_RESOLVER_VERBATIM_SYSTEM_PROMPT },
          { type: "text", text: RELATIONSHIP_RESOLVER_TASK_SCOPING_BLOCK },
        ],
        messages: [{ role: "user", content: buildLlmUserPrompt(args) }],
      },
      { signal: abortController.signal }
    );
    clearTimeout(timeoutHandle);
    const text = response.content
      .flatMap((block) => (block.type === "text" ? [block.text] : []))
      .join("")
      .trim();
    return parseLlmResponse(text, ids);
  } catch (e: unknown) {
    clearTimeout(timeoutHandle);
    const isAbort =
      (e instanceof Error && (e.name === "AbortError" || /abort/i.test(e.message))) ||
      abortController.signal.aborted;
    if (!isAbort) {
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[relationship_resolver] llm error:", msg.slice(0, 240));
    }
    return emptyLlmResult(isAbort ? "timeout" : "error");
  }
}

async function fetchExistingQueueKeys(
  supa: ServiceClient,
  itemIds: string[]
): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const { data, error } = await supa
    .from("relationship_review_queue")
    .select(
      "source_item_id, source_hash, candidate_person_id, candidate_full_name, candidate_relationship_kind, candidate_object_person_id, candidate_object_account_id, candidate_object_brand_id, candidate_object_property_id"
    )
    .in("source_item_id", itemIds)
    .in("review_status", ["pending", "auto_linked_audit_only"]);
  if (error) {
    console.warn("[relationship_resolver] queue dedup fetch error:", error.message);
    return new Set();
  }
  return new Set(((data as QueueDedupRow[] | null) ?? []).map(candidateIdentity));
}

async function writeBatchAuditLog(
  supa: ServiceClient,
  stats: RelationshipResolverStats,
  itemIds: string[],
  auditOnlyItemIds: string[],
  skippedSeniority: Array<{ item_id: string; seniority: PersonSeniority | null }>,
  durationMs: number
): Promise<void> {
  try {
    const { error } = await supa.from("audit_log").insert({
      agent_id: "relationship_resolver",
      tool: "resolve_relationship_candidates",
      args: {
        resolver_correlation_id: stats.correlation_id,
        item_count: itemIds.length,
        scanned: stats.scanned,
        skipped_personless: stats.skipped_personless,
        skipped_seniority: stats.skipped_seniority,
        skipped_existing_queue: stats.skipped_existing_queue,
        audit_only_matches: stats.audit_only_matches,
        queued_pending: stats.queued_pending,
        llm_invoked: stats.llm_invoked,
        llm_failures: stats.llm_failures,
        errors: stats.errors,
        confidence_band_histogram: stats.confidence_band_histogram,
        audit_only_item_ids: auditOnlyItemIds,
        skipped_seniority_items: skippedSeniority,
        duration_ms: durationMs,
      },
      security_flags: [],
    });
    if (error) {
      console.warn("[relationship_resolver] audit_log insert error:", error.message);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[relationship_resolver] audit_log insert threw:", msg.slice(0, 240));
  }
}

function makeBaseQueueRow(args: {
  item: ItemRow;
  sourceHash: string;
  correlationId: string;
  accountId: string | null;
  brandId: string | null;
  evidence: string;
  resolverUsedLlm: boolean;
}): Omit<
  QueueInsertRow,
  | "candidate_person_id"
  | "candidate_full_name"
  | "candidate_title"
  | "candidate_account_person_account_id"
  | "candidate_linkedin_url"
  | "candidate_public_profile_url"
  | "candidate_profile_claims"
  | "candidate_person_confidence"
  | "candidate_subject_person_id"
  | "candidate_object_person_id"
  | "candidate_object_account_id"
  | "candidate_object_brand_id"
  | "candidate_object_property_id"
  | "candidate_relationship_kind"
  | "candidate_relationship_confidence"
  | "llm_rationale"
  | "refusal_reason"
  | "candidate_ids_considered"
  | "confidence_band"
> {
  return {
    source_item_id: args.item.id,
    candidate_brand_id: args.brandId,
    candidate_account_id: args.accountId,
    source_url: args.item.url,
    source_label: sourceLabelForItem(args.item),
    source_published_at: args.item.published_at,
    source_accessed_at: new Date().toISOString(),
    source_hash: args.sourceHash,
    resolver_used_llm: args.resolverUsedLlm,
    resolver_correlation_id: args.correlationId,
    candidate_evidence_snippet: args.evidence,
    review_status: "pending",
  };
}

function pushIfNew(
  row: QueueInsertRow,
  rows: QueueInsertRow[],
  seen: Set<string>,
  stats: RelationshipResolverStats
): void {
  const key = candidateIdentity(row);
  if (seen.has(key)) {
    stats.skipped_existing_queue++;
    return;
  }
  seen.add(key);
  rows.push(row);
  const band = row.confidence_band ?? "refuse";
  stats.confidence_band_histogram[band]++;
}

function buildDeterministicQueueRow(args: {
  item: ItemRow;
  candidate: ParsedPersonCandidate;
  sourceHash: string;
  correlationId: string;
  accountId: string | null;
  brandId: string | null;
  evidence: string;
}): QueueInsertRow {
  const base = makeBaseQueueRow({
    item: args.item,
    sourceHash: args.sourceHash,
    correlationId: args.correlationId,
    accountId: args.accountId,
    brandId: args.brandId,
    evidence: args.evidence,
    resolverUsedLlm: false,
  });
  return {
    ...base,
    candidate_person_id: null,
    candidate_full_name: args.candidate.full_name,
    candidate_title: args.candidate.title,
    candidate_account_person_account_id: args.accountId,
    candidate_linkedin_url: null,
    candidate_public_profile_url: null,
    candidate_profile_claims: {
      seniority: args.candidate.seniority,
      relationship_kind: args.candidate.relationship_kind,
    },
    candidate_person_confidence: args.candidate.confidence,
    candidate_subject_person_id: null,
    candidate_object_person_id: null,
    candidate_object_account_id: args.candidate.relationship_kind ? args.accountId : null,
    candidate_object_brand_id: null,
    candidate_object_property_id: null,
    candidate_relationship_kind: args.candidate.relationship_kind,
    candidate_relationship_confidence: args.candidate.relationship_kind ? args.candidate.confidence : null,
    llm_rationale: null,
    refusal_reason: null,
    candidate_ids_considered: [],
    confidence_band: confidenceBand(args.candidate.confidence),
  };
}

function buildKnownPersonEdgeQueueRow(args: {
  item: ItemRow;
  person: AccountPersonRow;
  relationshipKind: RelationshipKind;
  sourceHash: string;
  correlationId: string;
  accountId: string | null;
  brandId: string | null;
  evidence: string;
  confidence: number;
}): QueueInsertRow {
  const base = makeBaseQueueRow({
    item: args.item,
    sourceHash: args.sourceHash,
    correlationId: args.correlationId,
    accountId: args.accountId,
    brandId: args.brandId,
    evidence: args.evidence,
    resolverUsedLlm: false,
  });
  return {
    ...base,
    candidate_person_id: args.person.id,
    candidate_full_name: null,
    candidate_title: null,
    candidate_account_person_account_id: args.person.account_id,
    candidate_linkedin_url: null,
    candidate_public_profile_url: args.person.linkedin_url,
    candidate_profile_claims: {},
    candidate_person_confidence: args.confidence,
    candidate_subject_person_id: args.person.id,
    candidate_object_person_id: null,
    candidate_object_account_id: args.accountId,
    candidate_object_brand_id: null,
    candidate_object_property_id: null,
    candidate_relationship_kind: args.relationshipKind,
    candidate_relationship_confidence: args.confidence,
    llm_rationale: null,
    refusal_reason: null,
    candidate_ids_considered: [args.person.id],
    confidence_band: confidenceBand(args.confidence),
  };
}

function buildLlmQueueRow(args: {
  item: ItemRow;
  llm: LlmRelationshipResult;
  sourceHash: string;
  correlationId: string;
  accountId: string | null;
  brandId: string | null;
  evidence: string;
  candidateIdsConsidered: string[];
}): QueueInsertRow {
  const base = makeBaseQueueRow({
    item: args.item,
    sourceHash: args.sourceHash,
    correlationId: args.correlationId,
    accountId: args.accountId,
    brandId: args.brandId,
    evidence: args.llm.evidence_quote ?? args.evidence,
    resolverUsedLlm: true,
  });
  return {
    ...base,
    candidate_person_id: args.llm.person_id,
    candidate_full_name: args.llm.person_id ? null : args.llm.candidate_name,
    candidate_title: null,
    candidate_account_person_account_id: args.accountId,
    candidate_linkedin_url: null,
    candidate_public_profile_url: null,
    candidate_profile_claims: {},
    candidate_person_confidence: args.llm.person_confidence || null,
    candidate_subject_person_id: args.llm.subject_person_id,
    candidate_object_person_id: args.llm.object_person_id,
    candidate_object_account_id: args.llm.object_account_id,
    candidate_object_brand_id: args.llm.object_brand_id,
    candidate_object_property_id: args.llm.object_property_id,
    candidate_relationship_kind: args.llm.relationship_kind,
    candidate_relationship_confidence: args.llm.relationship_confidence || null,
    llm_rationale: args.llm.relationship_rationale ?? args.llm.person_rationale,
    refusal_reason: args.llm.refusal_reason,
    candidate_ids_considered: args.candidateIdsConsidered,
    confidence_band:
      args.llm.relationship_confidence_band !== "refuse"
        ? args.llm.relationship_confidence_band
        : args.llm.person_confidence_band,
  };
}

async function insertPendingQueueRows(
  supa: ServiceClient,
  pendingRows: QueueInsertRow[],
  stats: RelationshipResolverStats
): Promise<void> {
  if (pendingRows.length === 0) return;

  try {
    const { error } = await supa.from("relationship_review_queue").insert(pendingRows);
    if (!error) {
      stats.queued_pending += pendingRows.length;
      return;
    }
    console.warn("[relationship_resolver] queue batch insert error:", error.message);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn("[relationship_resolver] queue batch insert threw:", msg.slice(0, 240));
  }

  for (const row of pendingRows) {
    try {
      const { error } = await supa.from("relationship_review_queue").insert(row);
      if (error) {
        stats.errors++;
        console.warn("[relationship_resolver] queue row insert error:", error.message);
        continue;
      }
      stats.queued_pending++;
    } catch (e: unknown) {
      stats.errors++;
      const msg = e instanceof Error ? e.message : String(e);
      console.warn("[relationship_resolver] queue row insert threw:", msg.slice(0, 240));
    }
  }
}

export async function resolveRelationshipCandidates(
  itemIds: string[],
  supa: ServiceClient = getServiceClient()
): Promise<RelationshipResolverStats> {
  const t0 = Date.now();
  const stats: RelationshipResolverStats = {
    scanned: 0,
    skipped_personless: 0,
    skipped_seniority: 0,
    skipped_existing_queue: 0,
    audit_only_matches: 0,
    queued_pending: 0,
    llm_invoked: 0,
    llm_failures: 0,
    errors: 0,
    confidence_band_histogram: { high: 0, medium: 0, low: 0, refuse: 0 },
    correlation_id: randomUUID(),
  };
  if (itemIds.length === 0) return stats;

  const { data: itemRows, error: itemsError } = await supa
    .from("items")
    .select("id, headline, ai_summary, raw_summary, source, source_name, source_category, url, published_at")
    .in("id", itemIds);
  if (itemsError) {
    stats.errors++;
    console.warn("[relationship_resolver] items fetch error:", itemsError.message);
    return stats;
  }
  const items = (itemRows as ItemRow[] | null) ?? [];

  const { data: linkRows, error: linksError } = await supa
    .from("item_account_links")
    .select("item_id, account_id")
    .in("item_id", itemIds);
  if (linksError) {
    stats.errors++;
    console.warn("[relationship_resolver] account link fetch error:", linksError.message);
  }
  const links = (linkRows as AccountLinkRow[] | null) ?? [];
  const accountIds = Array.from(new Set(links.map((link) => link.account_id)));

  const accountRows = accountIds.length
    ? await supa.from("accounts").select("id, canonical_name, domain").in("id", accountIds)
    : { data: [], error: null };
  if (accountRows.error) {
    stats.errors++;
    console.warn("[relationship_resolver] accounts fetch error:", accountRows.error.message);
  }
  const accounts = (accountRows.data as AccountRow[] | null) ?? [];

  const peopleRows = accountIds.length
    ? await supa
        .from("account_people")
        .select("id, account_id, full_name, title, linkedin_url, normalized_full_name, aliases, current_title, seniority, profile_status, is_deleted")
        .in("account_id", accountIds)
    : { data: [], error: null };
  if (peopleRows.error) {
    stats.errors++;
    console.warn("[relationship_resolver] account_people fetch error:", peopleRows.error.message);
  }
  const people = ((peopleRows.data as AccountPersonRow[] | null) ?? []).filter(
    (person) => person.is_deleted !== true
  );

  const brandRows = accountIds.length
    ? await supa.from("brands").select("id, canonical_name, aliases, account_id").in("account_id", accountIds)
    : { data: [], error: null };
  if (brandRows.error) {
    stats.errors++;
    console.warn("[relationship_resolver] brands fetch error:", brandRows.error.message);
  }
  const brands = (brandRows.data as BrandRow[] | null) ?? [];

  // Properties are optional context for LLM disambiguation. Fetching the whole
  // canonical list mirrors the sponsorship resolver, but the resolver still
  // queues candidates safely when this fetch fails.
  const propertyRows = await supa
    .from("properties")
    .select("id, canonical_name, aliases")
    .eq("is_deleted", false);
  if (propertyRows.error) {
    stats.errors++;
    console.warn("[relationship_resolver] properties fetch error:", propertyRows.error.message);
  }
  const properties = (propertyRows.data as PropertyRow[] | null) ?? [];

  const existingQueueKeys = await fetchExistingQueueKeys(supa, itemIds);
  const pendingRows: QueueInsertRow[] = [];
  const auditOnlyItemIds: string[] = [];
  const skippedSeniority: Array<{ item_id: string; seniority: PersonSeniority | null }> = [];
  let llmCalls = 0;

  const linksByItem = new Map<string, string[]>();
  for (const link of links) {
    const current = linksByItem.get(link.item_id) ?? [];
    current.push(link.account_id);
    linksByItem.set(link.item_id, current);
  }

  for (const item of items) {
    stats.scanned++;
    const haystack = itemHaystack(item);
    const sourceHash = sourceHashForItem(item);
    const evidence = evidenceForItem(item);
    const itemAccountIds = linksByItem.get(item.id) ?? [];
    const primaryAccountId = itemAccountIds[0] ?? null;
    const itemAccounts = accounts.filter((account) => itemAccountIds.includes(account.id));
    const itemPeople = people.filter((person) => itemAccountIds.includes(person.account_id));
    const itemBrands = brands.filter((brand) => brand.account_id && itemAccountIds.includes(brand.account_id));
    const primaryBrandId = itemBrands[0]?.id ?? null;
    const matchedPeople = [
      ...matchExistingPeople(haystack, itemPeople),
      ...matchPeopleByProfileUrl(haystack, itemPeople),
    ];
    const parsedPeople = extractNamedPeople(haystack);

    if (matchedPeople.length === 0 && parsedPeople.length === 0) {
      stats.skipped_personless++;
      continue;
    }

    const eligibleParsedPeople = parsedPeople.filter(
      (person) =>
        person.seniority !== null &&
        ALLOWED_AUTOMATED_SENIORITIES.has(person.seniority)
    );
    const parsedNeedsClassification = eligibleParsedPeople.some(
      (person) => !person.seniority || !person.relationship_kind
    );
    const ambiguous =
      matchedPeople.length > 1 ||
      (eligibleParsedPeople.length > 1 && matchedPeople.length === 0) ||
      (eligibleParsedPeople.length > 0 && matchedPeople.length === 0 && parsedNeedsClassification);

    if (ambiguous && llmCalls < MAX_LLM_CALLS_PER_BATCH) {
      llmCalls++;
      stats.llm_invoked++;
      const llm = await callRelationshipLlm({
        item,
        people: itemPeople,
        accounts: itemAccounts,
        brands: itemBrands,
        properties,
        evidence,
      });
      if (llm.status !== "ok") {
        stats.llm_failures++;
      }
      pushIfNew(
        buildLlmQueueRow({
          item,
          llm,
          sourceHash,
          correlationId: stats.correlation_id,
          accountId: primaryAccountId,
          brandId: primaryBrandId,
          evidence,
          candidateIdsConsidered: [
            ...itemPeople.map((person) => person.id),
            ...itemAccounts.map((account) => account.id),
            ...itemBrands.map((brand) => brand.id),
          ],
        }),
        pendingRows,
        existingQueueKeys,
        stats
      );
      continue;
    }

    const knownPerson = matchedPeople[0]?.person;
    const knownKind =
      relationshipKindFromTitle(knownPerson?.current_title ?? knownPerson?.title ?? null) ??
      parsedPeople[0]?.relationship_kind ??
      null;

    if (knownPerson && knownKind && primaryAccountId) {
      pushIfNew(
        buildKnownPersonEdgeQueueRow({
          item,
          person: knownPerson,
          relationshipKind: knownKind,
          sourceHash,
          correlationId: stats.correlation_id,
          accountId: primaryAccountId,
          brandId: primaryBrandId,
          evidence,
          confidence: HEURISTIC_HIGH_CONFIDENCE,
        }),
        pendingRows,
        existingQueueKeys,
        stats
      );
      continue;
    }

    if (knownPerson) {
      stats.audit_only_matches++;
      auditOnlyItemIds.push(item.id);
      continue;
    }

    for (const parsed of parsedPeople) {
      if (!parsed.seniority || !ALLOWED_AUTOMATED_SENIORITIES.has(parsed.seniority)) {
        stats.skipped_seniority++;
        skippedSeniority.push({ item_id: item.id, seniority: parsed.seniority });
        continue;
      }
      pushIfNew(
        buildDeterministicQueueRow({
          item,
          candidate: parsed,
          sourceHash,
          correlationId: stats.correlation_id,
          accountId: primaryAccountId,
          brandId: primaryBrandId,
          evidence,
        }),
        pendingRows,
        existingQueueKeys,
        stats
      );
    }
  }

  await insertPendingQueueRows(supa, pendingRows, stats);

  await writeBatchAuditLog(
    supa,
    stats,
    itemIds,
    auditOnlyItemIds,
    skippedSeniority,
    Date.now() - t0
  );

  return stats;
}

export const relationshipResolverTestHooks = {
  normalizePersonName,
  extractNamedPeople,
  relationshipKindFromTitle,
  parseSeniority,
  directionForRelationshipKind,
  parseLlmResponse,
};
