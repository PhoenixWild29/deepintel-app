// Shared types across the app.

export type SourceCategory =
  | "capital"
  | "client"
  | "deals"
  | "competitor"
  | "property"
  | "athlete"
  | "regulatory"
  | "safety"
  | "internal"
  | "investment"
  | "news";

export type Severity = "critical" | "high" | "medium" | "low";

export type PersonaId = "steve" | "dave" | "sarah" | "jason" | "ryan" | "michael";

export interface Item {
  id: string;
  external_id: string;
  source: string;             // "google_news", "sec_edgar", etc.
  source_category: SourceCategory;
  source_name: string;        // human-readable, "Reuters" etc.
  url: string;
  headline: string;
  raw_summary: string;
  ai_summary: string | null;
  ai_actions: Partial<Record<PersonaId, string>>;
  severity: Severity;
  persona_relevance: PersonaId[];
  tags: string[];
  published_at: string;
  fetched_at: string;
  reasoned_at: string | null;
}

export interface Profile {
  user_id: PersonaId;
  name: string;
  role: string;
  watchlist: string[];
  source_weights: Record<SourceCategory, number>;
  severity_threshold: Severity;
  cadence: string;
}

export interface RawItem {
  // What a source agent yields before Claude scoring.
  external_id: string;
  source: string;
  source_category: SourceCategory;
  source_name: string;
  url: string;
  headline: string;
  raw_summary: string;
  published_at: string;
  tags?: string[];
  // Admission metadata added by source orchestration and consumed only by
  // the Reasoner budget selector. This is intentionally not persisted.
  priority_tier?: 1 | 2 | 3;
}

export const SEVERITY_RANK: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

// PR-3 sales-intel surface — populated by the heuristic resolver +
// owner recommender, served by /api/items/:id/sales-context and
// (later) hydrated inline on /api/feed and /api/briefing.
export interface SalesContextAccount {
  account_id: string;
  name: string;
  confidence: number;
  link_type: string;
}

export interface SalesContextOwner {
  user_id: PersonaId;
  name: string;
  confidence: number;
  source: string;
  reason: string | null;
}

export interface SalesContext {
  item_id: string;
  accounts: SalesContextAccount[];
  recommended_owner: SalesContextOwner | null;
}

// PR-5/6 deal lifecycle — surfaced via /api/deals/maintenance/dashboard.
export interface DealMaintenanceCard {
  deal_id: string;
  deal_name: string;
  account_id: string;
  account_name: string;
  end_date: string | null;
  renewal_target_date: string | null;
  days_to_renewal: number | null;
  amount: number | null;
  currency: string | null;
  task_id: string | null;
  task_due_date: string | null;
  task_status: string | null;
  escalation_state: string | null;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  notes: string | null;
}

export interface MaintenanceDashboard {
  upcoming_renewals: DealMaintenanceCard[];
  overdue_followups: DealMaintenanceCard[];
  escalations: DealMaintenanceCard[];
  generated_at: string;
}

// Ask Curator (replaces the prose-synthesis layer). Per-search,
// post-retrieval, stateless. Re-ranks + annotates the pgvector result
// set; never mutates DB-backed Item fields.
export type CuratorStatus =
  | "ok"
  | "too_few_items"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error"
  | "skipped_keyword";

export interface CuratedItem {
  item_id: string;
  rank: number;
  why_matched: string;
  sportsbiz_relevance: number;
}

export interface DroppedItem {
  item_id: string;
  reason: string;
}

export interface CuratorResult {
  kept: CuratedItem[];
  dropped: DroppedItem[];
  theme: string | null;
}

// RE-1 Revenue Engine prospect candidate.
// Pulled from real items where source_category = 'investment'. Cards
// with a linked account display the account_name as the prospect;
// cards without a link display the headline as an "investment signal"
// (we don't fabricate a normalized prospect when no account link
// exists — staying honest about the data we have).
export interface RevenueProspect {
  item_id: string;
  headline: string;
  ai_summary: string | null;
  published_at: string;
  source_name: string | null;
  account_id: string | null;
  account_name: string | null;
  lane?: "investment" | "universe" | "venue";
  universe_tier?: 1 | 2 | 3 | null;
  basis?: string | null;
}

// RE-2 Implementation.md generation. The shape is intentionally
// stable so RE-3 (Outreach.mds) can consume an `ImplementationDraft`
// directly as its grounding input.
export type ImplementationStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error"
  | "ineligible"
  | "not_found";

export interface ImplementationDraft {
  item_id: string;
  markdown: string | null;
  status: ImplementationStatus;
  generated_at?: string;
}

// RE-3 Outreach.mds generation. Mirrors the ImplementationDraft shape
// so the UI's per-item state machine handles both panes uniformly.
export type OutreachStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error"
  | "ineligible"
  | "not_found";

export interface OutreachDraft {
  item_id: string;
  markdown: string | null;
  status: OutreachStatus;
  generated_at?: string;
}

// CH-1 Comms History entry — the substantive content store for
// approved Outreach.mds drafts. Distinct from audit_log (which holds
// metadata only).
export interface CommsHistoryEntry {
  id: string;
  account_id: string | null;
  item_id: string | null;
  persona_id: PersonaId;
  outreach_markdown: string;
  subject: string | null;
  angle_summary: string | null;
  implementation_md_hash: string | null;
  outreach_md_hash: string;
  correlation_id: string | null;
  created_at: string;
}

// CH-2 reader payload for the "Previous outreach to this prospect" panel.
// `total_count` is the true DB count (not entries.length) so the UI can
// show "Showing most recent N of M" when the cap engages. `join_key`
// is surfaced so the UI can render the right header copy depending on
// whether we resolved to an account_id or fell back to item_id lineage.
export interface CommsHistoryEntrySummary {
  id: string;
  created_at: string;
  persona_id: PersonaId;
  persona_name: string | null;
  subject: string | null;
  angle_summary: string | null;
}

export interface CommsHistoryEntryFull {
  id: string;
  created_at: string;
  persona_id: PersonaId;
  persona_name: string | null;
  subject: string | null;
  angle_summary: string | null;
  outreach_markdown: string;
  // CH-3 (Codex tightener): expose the audit correlation_id so the
  // Outreach route can stamp provenance — which prior comms_history
  // rows actually influenced this generation — into audit_log.args.
  // CommsHistoryEntry already has this column; this just lifts it into
  // the read-side summary the Outreach route consumes.
  correlation_id: string | null;
}

export interface CommsHistorySummary {
  total_count: number;
  most_recent: CommsHistoryEntrySummary | null;
  entries: CommsHistoryEntryFull[];
  join_key: { kind: "account_id" | "item_id"; value: string };
  cap: number;
}

// SO-1 (Strategic Revenue Engine Order 2): Strategy Oversight Agent.
// Detective layer that runs after each generation and emits structured
// flags when the generated artifact doesn't ground in the source content.
// Per Spec_Order_2 §2.2: severity drives whether the flag blocks
// approval (high) or is advisory (medium/low). Status drives the
// resolution lifecycle (open until acknowledged/escalated/regenerated
// in SO-3).
export type OversightFlagSeverity = "high" | "medium" | "low";

export type OversightFlagStatus =
  | "open"
  | "acknowledged"
  | "escalated"
  | "regenerated";

export type OversightSourceArtifact = "implementation" | "outreach";

// Read-side shape for the oversight_flags table.
export interface OversightFlag {
  id: string;
  account_id: string | null;
  item_id: string | null;
  source_artifact: OversightSourceArtifact;
  source_correlation_id: string;
  source_result_hash: string;
  severity: OversightFlagSeverity;
  quoted_claim: string;
  source_grounded_against: string;
  explanation: string;
  status: OversightFlagStatus;
  resolved_by_persona_id: PersonaId | null;
  resolved_reason: string | null;
  resolved_at: string | null;
  oversight_correlation_id: string;
  created_at: string;
}

// Status union for an oversight agent run. SO-1 covers the LLM-side
// statuses and "skipped" (Implementation didn't succeed). The route
// layer adds "store_error" when flag persistence fails — Codex SO-1
// tightener: distinguish DB-write failure from LLM/parse failure.
export type OversightAgentStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error";

export type OversightRunStatus =
  | OversightAgentStatus
  | "skipped"
  | "store_error";

// SO-2 reader contract for the "Oversight flags" panel.
// status_filter is the filter the caller asked for and is echoed back
// so the client knows what slice of the table the counts represent —
// per Codex SO-2 tightener: total_count and the severity histogram
// must be internally consistent with the same filter applied to entries
// (separate exact counts on the server, NOT client-side bucketing of a
// capped row set, so a cap-engaged response can still surface accurate
// counts).
export type OversightFlagStatusFilter = "open" | "all";

export interface OversightFlagSummary {
  status_filter: OversightFlagStatusFilter;
  total_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  entries: OversightFlag[];
  join_key: { kind: "account_id" | "item_id"; value: string };
  cap: number;
}

// Resolution action verbs. The persisted oversight_flags.status maps
// verb to past tense — "acknowledge" → "acknowledged", "escalate" →
// "escalated", "regenerate" → "regenerated" (the DB CHECK constraint
// only accepts the past-tense status values).
//
// Codex SO-3b tightener: the resolve action set is split from the
// regenerate action set so the SO-3a /resolve route and
// resolveOversightFlag() helper can ONLY type-accept Acknowledge /
// Escalate. The /regenerate route lives at a separate path
// (/api/revenue-engine/oversight-flags/[id]/regenerate) and uses the
// regenerate-only verb. The combined union is exported for places
// that need to accept any resolution verb (e.g. UI button rendering).
export type OversightFlagResolveAction = "acknowledge" | "escalate";
export type OversightFlagRegenerateAction = "regenerate";
export type OversightFlagResolutionAction =
  | OversightFlagResolveAction
  | OversightFlagRegenerateAction;

// SD-1 (Strategic Revenue Engine Order 3): Strategy Dev Agent.
// Strategy.md becomes a DB-backed, versioned, reviewer-approved
// artifact. SD-1 ships the schema + agent + DB-first reader; SD-2
// wires the admin input UI; SD-3 ships the version history + diff +
// approval workflow.
export type StrategyVersionStatus = "draft" | "approved" | "archived";

export interface StrategyVersion {
  id: string;
  version_number: string | null;
  status: StrategyVersionStatus;
  author_persona_id: PersonaId | null;
  approver_persona_id: PersonaId | null;
  rendered_markdown: string;
  input_certifications: string | null;
  input_locations: string | null;
  input_capabilities: string | null;
  input_tech_stack_and_tools: string | null;
  input_pricing_including_surge: string | null;
  input_recruiting_ability: string | null;
  input_goals_and_expectations: string | null;
  input_compliance_boundary: string;
  agent_correlation_id: string;
  approval_notes: string | null;
  approved_at: string | null;
  archived_at: string | null;
  created_at: string;
}

export type StrategyDevAgentStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error";

// Order 4 — Knowledge Base Layer. The corpus is structurally
// parallel to items but semantically different: each row is a piece
// of reference content (press release, deal history, terminology,
// case study, internal reference) rather than a time-stamped signal.
export type KnowledgeSourceKind =
  | "press_release"
  | "deal_history"
  | "terminology"
  | "case_study"
  | "internal_reference";

export type KnowledgeVerificationStatus =
  | "unverified"
  | "reviewed"
  | "canonical";

export interface KnowledgeItem {
  id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  body_markdown: string;
  source_url: string | null;
  internal_doc_tag: string | null;
  author_persona_id: PersonaId | null;
  source_item_id: string | null;
  brand_account_id: string | null;
  property_account_id: string | null;
  verification_status: KnowledgeVerificationStatus;
  superseded_by: string | null;
  acknowledged_by: PersonaId | null;
  acknowledged_at: string | null;
  ingested_at: string;
  created_at: string;
}

// Retrieval-shape returned by the match_knowledge_items RPC.
export interface KnowledgeItemMatch {
  id: string;
  source_kind: KnowledgeSourceKind;
  title: string;
  body_markdown: string;
  source_url: string | null;
  internal_doc_tag: string | null;
  author_persona_id: PersonaId | null;
  source_item_id: string | null;
  brand_account_id: string | null;
  property_account_id: string | null;
  verification_status: KnowledgeVerificationStatus;
  ingested_at: string;
  similarity: number;
}

export type KnowledgeBaseAgentStatus =
  | "ok"
  | "timeout"
  | "parse_error"
  | "validation_error"
  | "error"
  | "empty_corpus";

// Order 4.5 — Knowledge Base verification agent statuses. Parallel
// to the §6 verifier in Spec_Order_4_Knowledge_Base_Layer.md.
// "not_run" covers the early-exit cases where the verifier was
// never invoked (synthesis failed before verifier could run, or
// empty corpus).
export type KbVerifierStatus =
  | "ok"
  | "uncited_claim"
  | "timeout"
  | "parse_error"
  | "error"
  | "not_run";

// What the synthesis pass returns to the route. answer_markdown
// already passed citation validation; every [corpus_id:<id>] in it
// resolves to an entry in citations. If status !== "ok",
// answer_markdown is null and the UI renders the fallback state.
//
// verifier_status carries the Order 4.5 second-pass verifier's
// outcome for the FINAL (shipped or rejected) pass — useful for
// the route to log what gate the answer cleared.
//
// first_verifier_status carries the FIRST pass's verifier outcome
// even when a retry happened (Codex round-5 important #2). When
// first_verifier_status is "uncited_claim" but verifier_status is
// "ok" on the shipped retry, the audit row shows both that the
// verifier semantically caught a leak on the first pass AND that
// the retry recovered. Without this field, forensic queries lose
// the visibility into first-pass verifier rejection on shipped
// answers.
export interface KnowledgeBaseSynthesisResult {
  answer_markdown: string | null;
  citations: KnowledgeBaseCitation[];
  status: KnowledgeBaseAgentStatus;
  validation_reason: string | null;
  verifier_status: KbVerifierStatus;
  first_verifier_status: KbVerifierStatus;
}

// One citation in the Citations block. `cited_in_answer` is true
// when the corpus row was actually referenced in the synthesis
// output (subset of the curator's kept set).
export interface KnowledgeBaseCitation {
  corpus_id: string;
  title: string;
  source_kind: KnowledgeSourceKind;
  cited_in_answer: boolean;
}

// SD-3 list-row shape: metadata only, no rendered_markdown. The
// version history list omits the body to keep payloads small —
// detail view fetches a single full row by id.
export interface StrategyVersionSummary {
  id: string;
  version_number: string | null;
  status: StrategyVersionStatus;
  author_persona_id: PersonaId | null;
  approver_persona_id: PersonaId | null;
  agent_correlation_id: string;
  approval_notes: string | null;
  approved_at: string | null;
  archived_at: string | null;
  created_at: string;
  rendered_markdown_length: number;
}

// ============================================================================
// Order 5 — Brand and Property Entity Layer (Spec_Order_5_*.md, migration 0018).
// BP-1 ships schema-side types; BP-2 will add the resolver agent types, BP-3
// the admin-curation request/response shapes, BP-4 the public detail-view
// payloads.
// ============================================================================

// Locked enums from Spec_Order_5 §2.1 (BrandVertical), §2.2 (PropertyKind,
// PropertySportCategory), and §2.3 (SponsorshipDesignation,
// SponsorshipCategory, SponsorshipStatus, ActivationAssetKind,
// ResolverReviewStatus). Keep these unions in lockstep with the CHECK
// constraints in supabase/migrations/0018_brand_property_entities.sql;
// any change here requires a matching migration change in the same commit.
export type BrandVertical =
  | "financial_services"
  | "beverages"
  | "automotive"
  | "tech"
  | "consumer_goods"
  | "telecom"
  | "retail"
  | "healthcare"
  | "pharma"
  | "airlines"
  | "hotels"
  | "insurance"
  | "food"
  | "apparel"
  | "gaming"
  | "media"
  | "energy"
  | "crypto"
  | "other";

export type PropertyKind =
  | "league"
  | "team"
  | "venue"
  | "event"
  | "athlete"
  | "media_property"
  | "tour"
  | "conference"
  | "league_subproperty";

export type PropertySportCategory =
  | "nfl"
  | "nba"
  | "mlb"
  | "nhl"
  | "mls"
  | "ncaa"
  | "golf"
  | "tennis"
  | "racing"
  | "esports"
  | "boxing"
  | "mma"
  | "soccer"
  | "olympics"
  | "multi_sport"
  | "other";

export type SponsorshipDesignation =
  | "title_sponsor"
  | "presenting_sponsor"
  | "official_partner"
  | "official_supplier"
  | "proud_partner"
  | "powered_by"
  | "in_association_with"
  | "media_partner"
  | "founding_partner"
  | "marketing_partner"
  | "unspecified";

export type SponsorshipCategory =
  | "naming_rights"
  | "jersey_patch"
  | "entitlement"
  | "category_exclusivity"
  | "presenting_partnership"
  | "supplier"
  | "media"
  | "activation_only";

export type SponsorshipStatus =
  | "active"
  | "expired"
  | "terminated_early"
  | "announced_not_started"
  | "rumored"
  | "negotiating";

export type ActivationAssetKind =
  | "tv_spot"
  | "print_ad"
  | "digital_campaign"
  | "in_venue_signage"
  | "merchandise"
  | "event_activation"
  | "social_post"
  | "pr_campaign"
  | "other";

export type ResolverReviewStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "auto_linked";

// Read-side shapes for the new tables. Optional fields are columns the
// migration leaves nullable.
export interface Brand {
  id: string;
  canonical_name: string;
  aliases: string[];
  parent_brand_id: string | null;
  vertical: BrandVertical | null;
  country: string | null;
  region: string | null;
  aor_name: string | null;
  aor_contact: string | null;
  aor_last_updated: string | null;
  public_website: string | null;
  notes: string | null;
  account_id: string | null;
  is_deleted: boolean;
  created_by_persona_id: PersonaId | null;
  created_at: string;
  updated_at: string;
}

export interface Property {
  id: string;
  canonical_name: string;
  aliases: string[];
  parent_property_id: string | null;
  property_kind: PropertyKind;
  sport_category: PropertySportCategory | null;
  geography: string | null;
  public_website: string | null;
  notes: string | null;
  is_deleted: boolean;
  created_by_persona_id: PersonaId | null;
  created_at: string;
  updated_at: string;
}

export interface Sponsorship {
  id: string;
  brand_id: string;
  property_id: string;
  designation: SponsorshipDesignation;
  designation_text: string | null;
  sponsorship_category: SponsorshipCategory | null;
  start_date: string | null;
  end_date: string | null;
  renewal_target_date: string | null;
  annual_value: number | null;
  currency: string | null;
  // At least one of value_source_item_id / value_source_corpus_id must be
  // non-null when annual_value is non-null (CHECK constraint).
  value_source_item_id: string | null;
  value_source_corpus_id: string | null;
  status: SponsorshipStatus;
  source_item_ids: string[];
  is_category_exclusive: boolean;
  exclusive_category: ExclusiveCategory | null;
  territory: RightsTerritory | null;
  territory_note: string | null;
  exclusivity_source_url: string | null;
  exclusivity_source_label: string | null;
  exclusivity_source_accessed_at: string | null;
  deal_id: string | null;
  is_deleted: boolean;
  created_by_persona_id: PersonaId | null;
  created_at: string;
  updated_at: string;
}

// Rights and exclusivity layer. These unions mirror migration 0045 and are
// intentionally separate from SponsorshipCategory, which describes the type
// of sponsorship right rather than the buyer category it locks.
export type RightsHolderKind =
  | "governing_association"
  | "league"
  | "tour"
  | "event_organizer"
  | "sanctioning_body"
  | "commercial_agent"
  | "federation"
  | "other";

export type PropertyRightsRole =
  | "governing_association"
  | "event_organizer"
  | "league_operator"
  | "tour_operator"
  | "sanctioning_body"
  | "commercial_agent"
  | "co_rights_holder"
  | "unspecified";

export type ExclusiveCategory =
  | BrandVertical
  | "payments"
  | "banking"
  | "credit_card"
  | "wireless_carrier"
  | "beer"
  | "soft_drink"
  | "energy_drink"
  | "qsr";

export type RightsTerritory =
  | "global"
  | "worldwide"
  | "us"
  | "ca"
  | "mx"
  | "uk"
  | "eu"
  | "emea"
  | "apac"
  | "latam"
  | "mena"
  | "north_america"
  | "other";

export interface RightsHolder {
  id: string;
  canonical_name: string;
  aliases: string[];
  holder_kind: RightsHolderKind | null;
  country: string | null;
  region: string | null;
  public_website: string | null;
  notes: string | null;
  account_id: string | null;
  is_deleted: boolean;
  created_by_persona_id: PersonaId | null;
  created_at: string;
  updated_at: string;
}

export interface PropertyRight {
  id: string;
  property_id: string;
  rights_holder_id: string;
  role: PropertyRightsRole;
  is_primary: boolean;
  source_url: string | null;
  source_label: string | null;
  source_accessed_at: string | null;
  is_deleted: boolean;
  created_by_persona_id: PersonaId | null;
  created_at: string;
  updated_at: string;
}

export interface AmbushSignalEntityResolution {
  resolved_brand_id: string | null;
  resolved_property_id: string | null;
  market: RightsTerritory | null;
}

export type AmbushRightsStrength = "weak" | "strong" | "strongest";
export type AmbushRightsReviewStatus = "review_pending" | "confirmed" | "rejected";

export interface AmbushRightsAssessment {
  id: string;
  ambush_signal_id: string;
  is_ambush_candidate: boolean;
  proposed_strength: AmbushRightsStrength | null;
  conflicting_sponsorship_id: string | null;
  conflict_category: ExclusiveCategory | null;
  reasoning: string;
  review_status: AmbushRightsReviewStatus;
  reviewed_by_persona_id: PersonaId | null;
  reviewed_at: string | null;
  supersedes_assessment_id: string | null;
  basis_fingerprint: string;
  correlation_id: string;
  created_at: string;
  is_deleted: boolean;
}

export interface SponsorshipActivation {
  id: string;
  sponsorship_id: string;
  asset_kind: ActivationAssetKind;
  // At least one of asset_url / asset_file_ref must be non-null
  // (CHECK constraint).
  asset_url: string | null;
  asset_file_ref: string | null;
  published_at: string | null;
  notes: string | null;
  created_by_persona_id: PersonaId | null;
  created_at: string;
}

export type ActivationSignalAssetKind =
  | "commercial_collateral"
  | "in_store_promotion"
  | "outdoor_advertising"
  | "broadcast_spot"
  | "digital_campaign"
  | "athlete_ambassador"
  | "event_presence"
  | "other";

export type ActivationSignalStatus =
  | "review_pending"
  | "confirmed"
  | "rejected"
  | "archived";

export interface ActivationSignal {
  id: string;
  property_id: string;
  brand_id: string;
  sponsorship_id: string | null;
  is_ambush_candidate: boolean;
  asset_kind: ActivationSignalAssetKind;
  headline: string;
  summary: string;
  source_item_id: string | null;
  source_url: string;
  source_label: string;
  source_accessed_at: string;
  observed_at: string | null;
  status: ActivationSignalStatus;
  reviewed_by_persona_id: PersonaId | null;
  reviewed_at: string | null;
  confidence: number;
  classifier_used_llm: boolean;
  correlation_id: string;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
}

export interface ResolverReviewQueueEntry {
  id: string;
  // source_item_id is nullable + on delete set null so forensic content
  // (candidate IDs, confidence floats, LLM rationale, correlation id)
  // survives if the source item is later cleaned up. The queue is an
  // audit surface; see Codex round-1 BP-1 review.
  source_item_id: string | null;
  // Match against existing canonical rows. Null when the resolver did not
  // find a confident match; the *_new_*_name fields carry the parsed text
  // the resolver wants admin to consider for a new canonical row.
  candidate_brand_id: string | null;
  candidate_property_id: string | null;
  candidate_sponsorship_id: string | null;
  candidate_new_brand_name: string | null;
  candidate_new_property_name: string | null;
  // 0..1 floats, null when the resolver couldn't score.
  brand_match_confidence: number | null;
  property_match_confidence: number | null;
  resolver_used_llm: boolean;
  llm_rationale_brand: string | null;
  llm_rationale_property: string | null;
  is_sponsorship_event: boolean | null;
  review_status: ResolverReviewStatus;
  reviewed_by_persona_id: PersonaId | null;
  reviewed_at: string | null;
  resolver_correlation_id: string;
  created_at: string;
}

// ============================================================================
// Order 6 - People and Relationship Intelligence Layer (P6-1 schema + types).
// These unions mirror supabase/migrations/0024-0025. D2 keeps manager,
// contractor, and other in the schema; automated ingestion filters them out in
// later resolver work.
// ============================================================================

export type PersonDepartment =
  | "marketing"
  | "partnerships"
  | "sponsorships"
  | "brand"
  | "media"
  | "procurement"
  | "executive"
  | "agency"
  | "investor_relations"
  | "other";

export type PersonSeniority =
  | "c_suite"
  | "evp_svp"
  | "vp"
  | "director"
  | "manager"
  | "advisor"
  | "board"
  | "contractor"
  | "other";

export type PersonProfileStatus =
  | "draft_candidate"
  | "review_pending"
  | "canonical"
  | "rejected"
  | "archived";

export type PersonResolutionStatus =
  | "admin_curated"
  | "auto_resolved_pending_review"
  | "auto_resolved_approved"
  | "manual_imported"
  | "rejected";

export interface AccountPerson {
  id: string;
  account_id: string;
  full_name: string;
  title: string | null;
  linkedin_url: string | null;
  source_url: string | null;
  source_confidence: number | null;
  pii_level: string | null;
  normalized_full_name: string;
  aliases: string[];
  current_title: string | null;
  department: PersonDepartment | null;
  seniority: PersonSeniority | null;
  public_city: string | null;
  public_region: string | null;
  profile_status: PersonProfileStatus;
  resolution_status: PersonResolutionStatus;
  primary_source_url: string | null;
  primary_source_label: string | null;
  primary_source_accessed_at: string | null;
  last_verified_at: string | null;
  verified_by_persona_id: PersonaId | null;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
}

export type RelationshipKind =
  | "worked_with"
  | "reports_to"
  | "former_colleague"
  | "board_overlap"
  | "advisor_to"
  | "introduced_by"
  | "public_event_overlap"
  | "current_employee"
  | "former_employee"
  | "board_member"
  | "advisor"
  | "contractor"
  | "agency_of_record_contact"
  | "investor"
  | "public_spokesperson"
  | "decision_maker_for";

export type RelationshipDirection = "directed" | "undirected";

export type RelationshipStatus =
  | "review_pending"
  | "canonical"
  | "rejected"
  | "archived";

export type RelationshipResolutionStatus = PersonResolutionStatus;

export type RelationshipStrength = "explicit" | "strong_public" | "weak_public";

export interface Relationship {
  id: string;
  relationship_kind: RelationshipKind;
  subject_person_id: string;
  object_person_id: string | null;
  object_account_id: string | null;
  object_brand_id: string | null;
  object_property_id: string | null;
  direction: RelationshipDirection;
  status: RelationshipStatus;
  resolution_status: RelationshipResolutionStatus;
  relationship_strength: RelationshipStrength;
  start_date: string | null;
  end_date: string | null;
  is_current: boolean | null;
  source_url: string | null;
  source_label: string | null;
  source_published_at: string | null;
  source_accessed_at: string | null;
  source_quote: string | null;
  source_hash: string | null;
  confidence: number | null;
  resolver_used_llm: boolean;
  resolver_correlation_id: string | null;
  created_by_persona_id: PersonaId | null;
  reviewed_by_persona_id: PersonaId | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  is_deleted: boolean;
}

export interface RelationshipSource {
  id: string;
  relationship_id: string;
  source_url: string;
  source_label: string;
  source_published_at: string | null;
  source_accessed_at: string;
  source_quote: string | null;
  source_hash: string;
  created_by_persona_id: PersonaId | null;
  created_at: string;
}

export type RelationshipReviewStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "needs_more_evidence"
  | "auto_linked_audit_only";

export type RelationshipConfidenceBand = "high" | "medium" | "low" | "refuse";

export interface RelationshipReviewQueueRow {
  id: string;
  source_item_id: string | null;
  candidate_deal_id: string | null;
  candidate_brand_id: string | null;
  candidate_account_id: string | null;
  manual_upload_id: string | null;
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
  source_url: string | null;
  source_label: string | null;
  source_published_at: string | null;
  source_accessed_at: string | null;
  source_hash: string | null;
  resolver_used_llm: boolean;
  llm_rationale: string | null;
  refusal_reason: string | null;
  candidate_ids_considered: unknown[];
  confidence_band: RelationshipConfidenceBand | null;
  resolver_correlation_id: string;
  review_status: RelationshipReviewStatus;
  reviewed_by_persona_id: PersonaId | null;
  reviewed_at: string | null;
  rejected_at: string | null;
  created_at: string;
  updated_at: string;
}

// SO-3b: read-side shape for regenerated_artifacts rows. Only used by
// future forensic queries; SO-3b itself doesn't expose a reader, but
// the type lives here so SO-3b consumers and any future reader API
// can share it.
export interface RegeneratedArtifact {
  id: string;
  account_id: string | null;
  item_id: string | null;
  source_artifact: OversightSourceArtifact;
  source_correlation_id: string;
  source_result_hash: string;
  markdown: string;
  triggering_flag_id: string | null;
  regenerated_by_persona_id: PersonaId | null;
  regeneration_correlation_id: string;
  regenerated_at: string;
  new_correlation_id: string | null;
  new_result_hash: string | null;
}
