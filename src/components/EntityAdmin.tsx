"use client";

// Order 5 BP-3 — Entity Admin client surface.
//
// Three tabs:
//   - Review Queue: pending resolver decisions hydrated with item +
//     candidate canonical context. Approve / Reject buttons stamp the
//     human verb on the row (resolver_review_queue lifecycle CHECK).
//   - Brands: list + create form. Click a row to inline-edit aliases
//     + vertical + country / region / AOR fields.
//   - Properties: same shape with property_kind + sport_category +
//     geography.
//
// Optimistic UI: actions update local state immediately, then refresh
// from the server on the next tab visit. Errors surface inline; the
// row state rolls back on failure.

import Link from "next/link";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import type {
  ActivationSignal,
  Brand,
  BrandVertical,
  PersonaId,
  Property,
  PropertyKind,
  PropertySportCategory,
  ResolverReviewQueueEntry,
  RightsTerritory,
} from "@/types";

// Shape returned by /api/entity-admin/review-queue (matches the
// HydratedReviewQueueEntry in brand-property-store.ts).
interface HydratedReviewRow extends ResolverReviewQueueEntry {
  item_headline: string | null;
  item_ai_summary: string | null;
  item_source_name: string | null;
  item_source_category: string | null;
  item_published_at: string | null;
  candidate_brand_canonical_name: string | null;
  candidate_property_canonical_name: string | null;
  candidate_sponsorship_status: string | null;
  candidate_sponsorship_designation: string | null;
}

interface ActivationSponsorshipOption {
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
}

interface ActivationReviewRow extends ActivationSignal {
  brand: { canonical_name: string } | { canonical_name: string }[] | null;
  property: { canonical_name: string } | { canonical_name: string }[] | null;
  sponsorship: ActivationSponsorshipOption | ActivationSponsorshipOption[] | null;
  item: {
    headline: string | null;
    source_name: string | null;
    published_at: string | null;
  } | {
    headline: string | null;
    source_name: string | null;
    published_at: string | null;
  }[] | null;
  eligible_sponsorships?: ActivationSponsorshipOption[];
}

export interface RightsReviewRow {
  id: string;
  ambush_signal_id: string;
  proposed_strength: "weak" | "strong" | "strongest";
  conflict_category: string | null;
  reasoning: string;
  review_status: "review_pending" | "confirmed" | "rejected";
  supersedes_assessment_id: string | null;
  created_at: string;
}

export interface RightsAdminSnapshot {
  signals: Array<{
    id: string;
    ambusher: string;
    headline: string;
    grade: "weak" | "strong" | "strongest";
    market: string | null;
  }>;
  rights_assessments: RightsReviewRow[];
  rights_territories: RightsTerritory[];
  pending_rights_assessments: RightsReviewRow[];
  diagnostics: { pending_rights_assessment_count: number };
}

export interface RightsAssessmentCard {
  signal: RightsAdminSnapshot["signals"][number];
  history: RightsReviewRow[];
  supersededIds: Set<string>;
}

export function buildRightsAssessmentCards(
  snapshot: RightsAdminSnapshot,
): RightsAssessmentCard[] {
  return snapshot.signals.flatMap((signal) => {
    const history = snapshot.rights_assessments
      .filter((assessment) => assessment.ambush_signal_id === signal.id)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (history.length === 0) return [];
    return [{
      signal,
      history,
      supersededIds: new Set(
        history
          .map((assessment) => assessment.supersedes_assessment_id)
          .filter((id): id is string => Boolean(id)),
      ),
    }];
  });
}

export function marketSelectionValue(value: string): RightsTerritory | null {
  return value === "" ? null : value as RightsTerritory;
}

interface EntityAdminProps {
  persona: PersonaId;
  initialBrands: Brand[];
  initialProperties: Property[];
  initialQueue: HydratedReviewRow[];
}

const BRAND_VERTICALS: BrandVertical[] = [
  "financial_services", "beverages", "automotive", "tech", "consumer_goods",
  "telecom", "retail", "healthcare", "pharma", "airlines", "hotels",
  "insurance", "food", "apparel", "gaming", "media", "energy", "crypto", "other",
];

const PROPERTY_KINDS: PropertyKind[] = [
  "league", "team", "venue", "event", "athlete",
  "media_property", "tour", "conference", "league_subproperty",
];

const SPORT_CATEGORIES: PropertySportCategory[] = [
  "nfl", "nba", "mlb", "nhl", "mls", "ncaa", "golf", "tennis",
  "racing", "esports", "boxing", "mma", "soccer", "olympics",
  "multi_sport", "other",
];

type Tab = "queue" | "activations" | "brands" | "properties" | "rights";

interface BrandDraft {
  canonical_name: string;
  aliasesRaw: string;
  vertical: BrandVertical | "";
  country: string;
  region: string;
  aor_name: string;
  aor_contact: string;
}

interface PropertyDraft {
  canonical_name: string;
  aliasesRaw: string;
  property_kind: PropertyKind;
  sport_category: PropertySportCategory | "";
  geography: string;
}

function brandToDraft(b: Brand): BrandDraft {
  return {
    canonical_name: b.canonical_name,
    aliasesRaw: b.aliases.join(", "),
    vertical: b.vertical ?? "",
    country: b.country ?? "",
    region: b.region ?? "",
    aor_name: b.aor_name ?? "",
    aor_contact: b.aor_contact ?? "",
  };
}

function propertyToDraft(p: Property): PropertyDraft {
  return {
    canonical_name: p.canonical_name,
    aliasesRaw: p.aliases.join(", "),
    property_kind: p.property_kind,
    sport_category: p.sport_category ?? "",
    geography: p.geography ?? "",
  };
}

function fmtConfidence(c: number | null): string {
  if (c === null || c === undefined) return "—";
  return `${(c * 100).toFixed(0)}%`;
}

function fmtTimestamp(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

function parseAliases(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function pickEmbedded<T>(value: T | T[] | null | undefined): T | null {
  if (value === null || value === undefined) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function fmtActivationKind(value: string): string {
  return value.replace(/_/g, " ");
}

function fmtMoney(amount: number | null, currency: string | null): string {
  if (amount === null || amount === undefined) return "";
  const c = currency || "USD";
  if (amount >= 1_000_000) return `${c} ${(amount / 1_000_000).toFixed(1)}M`;
  if (amount >= 1_000) return `${c} ${(amount / 1_000).toFixed(0)}K`;
  return `${c} ${amount}`;
}

function fmtSponsorshipOption(option: ActivationSponsorshipOption): string {
  const label = option.designation_text ?? fmtActivationKind(option.designation);
  const value = fmtMoney(option.annual_value, option.currency);
  return [label, option.status, option.end_date ? `ends ${option.end_date}` : null, value || null]
    .filter(Boolean)
    .join(" | ");
}

// ============================================================================
// Review Queue tab
// ============================================================================

// Per-row approval state. When a row is being approved, the admin
// expands an inline panel with brand+property dropdowns (defaults to
// the resolver's candidates). Confirm calls the API with the chosen
// IDs; cancel collapses the panel.
interface ApprovalDraft {
  rowId: string;
  brandId: string; // "" when admin hasn't selected one
  propertyId: string;
}

function ReviewQueueTab({
  rows,
  setRows,
  brands,
  properties,
  onCreateBrandFromCandidate,
}: {
  rows: HydratedReviewRow[];
  setRows: (rows: HydratedReviewRow[]) => void;
  brands: Brand[];
  properties: Property[];
  onCreateBrandFromCandidate: (name: string) => void;
}) {
  const [working, setWorking] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [approval, setApproval] = useState<ApprovalDraft | null>(null);
  const [lastApproveResult, setLastApproveResult] = useState<{
    rowId: string;
    sponsorshipId: string;
  } | null>(null);

  const onReject = async (id: string) => {
    setWorking(id);
    setErr(null);
    try {
      const res = await fetch(`/api/entity-admin/review-queue/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reject" }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setErr(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
        return;
      }
      setRows(rows.filter((r) => r.id !== id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  const openApproval = (r: HydratedReviewRow) => {
    setErr(null);
    setApproval({
      rowId: r.id,
      brandId: r.candidate_brand_id ?? "",
      propertyId: r.candidate_property_id ?? "",
    });
  };

  const submitApproval = async () => {
    if (!approval) return;
    setWorking(approval.rowId);
    setErr(null);
    try {
      const res = await fetch(
        `/api/entity-admin/review-queue/${approval.rowId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "approve",
            brand_id: approval.brandId || undefined,
            property_id: approval.propertyId || undefined,
          }),
        }
      );
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setErr(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
        return;
      }
      const sponsorshipId = typeof j.sponsorship_id === "string" ? j.sponsorship_id : "";
      setLastApproveResult({ rowId: approval.rowId, sponsorshipId });
      setRows(rows.filter((r) => r.id !== approval.rowId));
      setApproval(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="space-y-3">
        {lastApproveResult && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs px-3 py-2">
            Approved. Sponsorship linked:{" "}
            <span className="font-mono">
              {lastApproveResult.sponsorshipId.slice(0, 8)}…
            </span>
          </div>
        )}
        <div className="text-sm text-stadium-text/60 py-8 text-center">
          No pending resolver decisions. New items get queued here as the
          cron runs through ingested items.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {err && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs px-3 py-2">
          {err}
        </div>
      )}
      {lastApproveResult && (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 text-xs px-3 py-2">
          Approved. Sponsorship linked:{" "}
          <span className="font-mono">
            {lastApproveResult.sponsorshipId.slice(0, 8)}…
          </span>
        </div>
      )}
      {rows.map((r) => {
        const isApproving = approval?.rowId === r.id;
        const candidateBrandLabel =
          r.candidate_brand_canonical_name ??
          r.candidate_new_brand_name ??
          "—";
        const candidatePropertyLabel =
          r.candidate_property_canonical_name ??
          r.candidate_new_property_name ??
          "—";
        return (
          <div
            key={r.id}
            className="rounded-lg border border-stadium-border bg-stadium-panel/60 p-4 space-y-2"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0">
                <div className="text-xs uppercase tracking-widest text-stadium-text/40 mb-1">
                  {r.item_source_category ?? "?"} ·{" "}
                  {fmtTimestamp(r.item_published_at)}
                </div>
                <div className="text-sm text-white font-medium leading-snug">
                  {r.item_headline ?? "(missing headline)"}
                </div>
                {r.item_ai_summary && (
                  <div className="text-xs text-stadium-text/70 mt-1 leading-relaxed">
                    {r.item_ai_summary.slice(0, 240)}
                    {r.item_ai_summary.length > 240 ? "…" : ""}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-1 shrink-0">
                <button
                  onClick={() => openApproval(r)}
                  disabled={working === r.id}
                  className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  Approve…
                </button>
                <button
                  onClick={() => onReject(r.id)}
                  disabled={working === r.id}
                  className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 hover:text-white disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-stadium-text/40 uppercase tracking-widest mb-0.5">
                  Brand candidate
                </div>
                <div className="text-stadium-text">{candidateBrandLabel}</div>
                <div className="text-stadium-text/50">
                  {fmtConfidence(r.brand_match_confidence)}{" "}
                  {r.resolver_used_llm ? "· LLM" : "· heuristic"}
                </div>
                {r.candidate_new_brand_name && !r.candidate_brand_id && (
                  <button
                    type="button"
                    onClick={() => onCreateBrandFromCandidate(r.candidate_new_brand_name!)}
                    className="mt-2 text-[10px] uppercase tracking-widest font-display px-2.5 py-1 rounded-lg border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/10"
                  >
                    Create brand
                  </button>
                )}
                {r.llm_rationale_brand && (
                  <div className="text-stadium-text/60 italic mt-1">
                    {r.llm_rationale_brand}
                  </div>
                )}
              </div>
              <div>
                <div className="text-stadium-text/40 uppercase tracking-widest mb-0.5">
                  Property candidate
                </div>
                <div className="text-stadium-text">{candidatePropertyLabel}</div>
                <div className="text-stadium-text/50">
                  {fmtConfidence(r.property_match_confidence)}
                </div>
                {r.llm_rationale_property && (
                  <div className="text-stadium-text/60 italic mt-1">
                    {r.llm_rationale_property}
                  </div>
                )}
              </div>
            </div>

            {isApproving && approval && (
              <div className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-2">
                <div className="text-[11px] uppercase tracking-widest font-display text-emerald-200/80">
                  Confirm Brand × Property for canonical link
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[10px] uppercase tracking-widest text-stadium-text/50">
                      Brand
                    </label>
                    <select
                      value={approval.brandId}
                      onChange={(e) =>
                        setApproval({ ...approval, brandId: e.target.value })
                      }
                      className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-2 py-1.5 text-xs text-white"
                    >
                      <option value="">— select brand —</option>
                      {brands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.canonical_name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] uppercase tracking-widest text-stadium-text/50">
                      Property
                    </label>
                    <select
                      value={approval.propertyId}
                      onChange={(e) =>
                        setApproval({ ...approval, propertyId: e.target.value })
                      }
                      className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-2 py-1.5 text-xs text-white"
                    >
                      <option value="">— select property —</option>
                      {properties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.canonical_name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="text-[10px] text-stadium-text/60">
                  Approving will find-or-create a Sponsorship for the
                  selected Brand × Property and append this item as a
                  source. If a brand or property is missing, create it
                  in the Brands / Properties tab first.
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={submitApproval}
                    disabled={
                      working === r.id ||
                      approval.brandId === "" ||
                      approval.propertyId === ""
                    }
                    className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                  >
                    Confirm Approve
                  </button>
                  <button
                    onClick={() => setApproval(null)}
                    disabled={working === r.id}
                    className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 hover:text-white disabled:opacity-50"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {r.candidate_sponsorship_id && (
              <div className="text-xs text-stadium-text/60">
                Resolver linked to sponsorship{" "}
                <span className="font-mono">
                  {r.candidate_sponsorship_id.slice(0, 8)}…
                </span>{" "}
                ({r.candidate_sponsorship_status ?? "?"} ·{" "}
                {r.candidate_sponsorship_designation ?? "?"})
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// Activation review tab
// ============================================================================

function ActivationsTab({
  rows,
  setRows,
}: {
  rows: ActivationReviewRow[];
  setRows: (rows: ActivationReviewRow[]) => void;
}) {
  const [working, setWorking] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [selectedSponsorships, setSelectedSponsorships] = useState<Record<string, string>>({});

  const review = async (
    row: ActivationReviewRow,
    action: "confirm" | "reject"
  ) => {
    setWorking(row.id);
    setErr(null);
    try {
      const selected =
        selectedSponsorships[row.id] !== undefined
          ? selectedSponsorships[row.id]
          : row.sponsorship_id ?? "";
      const res = await fetch(`/api/entity-admin/activations/${row.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          sponsorship_id: action === "confirm" && selected ? selected : undefined,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setErr(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
        return;
      }
      setRows(rows.filter((r) => r.id !== row.id));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  if (rows.length === 0) {
    return (
      <div className="text-sm text-stadium-text/60 py-8 text-center">
        No pending activation signals. New activation or ambush candidates will appear here after feed classification.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {err && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs px-3 py-2">
          {err}
        </div>
      )}
      {rows.map((row) => {
        const brand = pickEmbedded(row.brand);
        const property = pickEmbedded(row.property);
        const sponsorship = pickEmbedded(row.sponsorship);
        const item = pickEmbedded(row.item);
        const options = row.eligible_sponsorships ?? [];
        const selected =
          selectedSponsorships[row.id] !== undefined
            ? selectedSponsorships[row.id]
            : row.sponsorship_id ?? "";
        return (
          <div
            key={row.id}
            className="rounded-lg border border-stadium-border bg-stadium-panel/60 p-4 space-y-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs uppercase tracking-widest text-stadium-text/40 mb-1">
                  {brand?.canonical_name ?? "Brand"} | {property?.canonical_name ?? "Property"}
                </div>
                <div className="text-sm text-white font-medium leading-snug">
                  {item?.headline ?? row.headline}
                </div>
                <div className="text-xs text-stadium-text/60 mt-1">
                  {fmtActivationKind(row.asset_kind)} | {(row.confidence * 100).toFixed(0)}% confidence
                  {row.classifier_used_llm ? " | LLM" : " | heuristic"}
                </div>
              </div>
              <span
                className={`shrink-0 text-[10px] uppercase tracking-widest rounded px-2 py-0.5 border ${
                  selected
                    ? "border-emerald-500/40 text-emerald-300 bg-emerald-500/10"
                    : "border-amber-500/40 text-accent-gold bg-amber-500/10"
                }`}
              >
                {selected ? "Sponsorship" : "Ambush"}
              </span>
            </div>

            <p className="text-xs text-stadium-text/70 leading-relaxed">{row.summary}</p>

            <div className="grid md:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-stadium-text/40 uppercase tracking-widest mb-1">
                  Sponsorship linkage
                </div>
                <select
                  value={selected}
                  onChange={(e) =>
                    setSelectedSponsorships({
                      ...selectedSponsorships,
                      [row.id]: e.target.value,
                    })
                  }
                  className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-2 py-1.5 text-xs text-white"
                >
                  <option value="">no known sponsorship on record</option>
                  {sponsorship && !options.some((o) => o.id === sponsorship.id) && (
                    <option value={sponsorship.id}>{fmtSponsorshipOption(sponsorship)}</option>
                  )}
                  {options.map((option) => (
                    <option key={option.id} value={option.id}>
                      {fmtSponsorshipOption(option)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <div className="text-stadium-text/40 uppercase tracking-widest mb-1">
                  Provenance
                </div>
                <div className="break-words">
                  <a
                    href={row.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent-blue hover:text-white"
                  >
                    {row.source_label}
                  </a>
                  {" | "}
                  accessed {fmtTimestamp(row.source_accessed_at)}
                  {item?.source_name ? ` | ${item.source_name}` : ""}
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                onClick={() => review(row, "confirm")}
                disabled={working === row.id}
                className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/50 text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                onClick={() => review(row, "reject")}
                disabled={working === row.id}
                className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 hover:text-white disabled:opacity-50"
              >
                Reject
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ============================================================================
// Brands tab
// ============================================================================

function BrandsTab({
  brands,
  setBrands,
  prefillName,
  onPrefillUsed,
}: {
  brands: Brand[];
  setBrands: (b: Brand[]) => void;
  prefillName: string | null;
  onPrefillUsed: () => void;
}) {
  const [name, setName] = useState("");
  const [aliasesRaw, setAliasesRaw] = useState("");
  const [vertical, setVertical] = useState<BrandVertical | "">("");
  const [country, setCountry] = useState("");
  const [region, setRegion] = useState("");
  const [aorName, setAorName] = useState("");
  const [aorContact, setAorContact] = useState("");
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<BrandDraft | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  useEffect(() => {
    if (!prefillName) return;
    setName(prefillName);
    onPrefillUsed();
  }, [prefillName, onPrefillUsed]);

  const onCreate = async () => {
    if (name.trim().length === 0) return;
    setWorking(true);
    setErr(null);
    try {
      const res = await fetch("/api/entity-admin/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canonical_name: name.trim(),
          aliases: parseAliases(aliasesRaw),
          vertical: vertical || null,
          country: country.trim() || null,
          region: region.trim() || null,
          aor_name: aorName.trim() || null,
          aor_contact: aorContact.trim() || null,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setErr(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
        return;
      }
      const newBrand = j.brand as Brand;
      // Optimistic insert sorted by canonical_name.
      setBrands(
        [...brands, newBrand].sort((a, b) =>
          a.canonical_name.localeCompare(b.canonical_name)
        )
      );
      setName("");
      setAliasesRaw("");
      setVertical("");
      setCountry("");
      setRegion("");
      setAorName("");
      setAorContact("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const saveEdit = async (brand: Brand) => {
    if (!draft || draft.canonical_name.trim().length === 0) return;
    const previous = brands;
    const optimistic: Brand = {
      ...brand,
      canonical_name: draft.canonical_name.trim(),
      aliases: parseAliases(draft.aliasesRaw),
      vertical: draft.vertical || null,
      country: draft.country.trim() || null,
      region: draft.region.trim() || null,
      aor_name: draft.aor_name.trim() || null,
      aor_contact: draft.aor_contact.trim() || null,
    };
    setWorking(true);
    setErr(null);
    setBrands(previous.map((b) => (b.id === brand.id ? optimistic : b)));
    try {
      const res = await fetch(`/api/entity-admin/brands/${brand.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canonical_name: optimistic.canonical_name,
          aliases: optimistic.aliases,
          vertical: optimistic.vertical,
          country: optimistic.country,
          region: optimistic.region,
          aor_name: optimistic.aor_name,
          aor_contact: optimistic.aor_contact,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      const saved = j.brand as Brand;
      setBrands(previous.map((b) => (b.id === brand.id ? saved : b)).sort((a, b) => a.canonical_name.localeCompare(b.canonical_name)));
      setEditingId(null);
      setDraft(null);
    } catch (e) {
      setBrands(previous);
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const deleteBrand = async (brand: Brand) => {
    const previous = brands;
    setWorking(true);
    setErr(null);
    setBrands(previous.filter((b) => b.id !== brand.id));
    try {
      const res = await fetch(`/api/entity-admin/brands/${brand.id}`, { method: "DELETE" });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setDeleteConfirmId(null);
      if (editingId === brand.id) {
        setEditingId(null);
        setDraft(null);
      }
    } catch (e) {
      setBrands(previous);
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-stadium-border bg-stadium-panel/60 p-4 space-y-2">
        <div className="font-display text-sm uppercase tracking-widest text-stadium-text/70">
          New Brand
        </div>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Canonical name (e.g. Wells Fargo)"
          className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
        />
        <input
          type="text"
          value={aliasesRaw}
          onChange={(e) => setAliasesRaw(e.target.value)}
          placeholder="Aliases (comma-separated): WFC, Wells Fargo & Co"
          className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
        />
        <div className="grid grid-cols-2 gap-2">
          <select
            value={vertical}
            onChange={(e) => setVertical(e.target.value as BrandVertical | "")}
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white"
          >
            <option value="">— vertical —</option>
            {BRAND_VERTICALS.map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="Country"
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
          />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
            placeholder="Region"
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
          />
          <input
            type="text"
            value={aorName}
            onChange={(e) => setAorName(e.target.value)}
            placeholder="AOR name"
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
          />
          <input
            type="text"
            value={aorContact}
            onChange={(e) => setAorContact(e.target.value)}
            placeholder="AOR contact"
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
          />
        </div>
        <button
          onClick={onCreate}
          disabled={working || name.trim().length === 0}
          className="text-xs uppercase tracking-widest font-display px-4 py-2 rounded-lg bg-accent-blue/20 border border-accent-blue/50 text-accent-blue hover:bg-accent-blue/30 disabled:opacity-50"
        >
          {working ? "Creating…" : "Create Brand"}
        </button>
        {err && (
          <div className="text-xs text-red-300 mt-1">{err}</div>
        )}
      </div>

      <div className="space-y-2">
        <div className="font-display text-sm uppercase tracking-widest text-stadium-text/70 mb-1">
          Existing ({brands.length})
        </div>
        {brands.length === 0 && (
          <div className="text-sm text-stadium-text/60 py-4 text-center">
            No brands yet. Create the first canonical brand above; the
            resolver will start matching items to it on the next cron.
          </div>
        )}
        {brands.map((b) => (
          <div
            key={b.id}
            onClick={() => {
              if (editingId === b.id) return;
              setEditingId(b.id);
              setDraft(brandToDraft(b));
              setDeleteConfirmId(null);
              setErr(null);
            }}
            className="rounded-lg border border-stadium-border bg-stadium-panel/40 px-3 py-2 text-sm cursor-pointer hover:border-accent-blue/40"
          >
            {editingId === b.id && draft ? (
              <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                <input value={draft.canonical_name} onChange={(e) => setDraft({ ...draft, canonical_name: e.target.value })} className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                <input value={draft.aliasesRaw} onChange={(e) => setDraft({ ...draft, aliasesRaw: e.target.value })} className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                <div className="grid grid-cols-3 gap-2">
                  <select value={draft.vertical} onChange={(e) => setDraft({ ...draft, vertical: e.target.value as BrandVertical | "" })} className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white">
                    <option value="">— vertical —</option>
                    {BRAND_VERTICALS.map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                  <input value={draft.country} onChange={(e) => setDraft({ ...draft, country: e.target.value })} placeholder="Country" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                  <input value={draft.region} onChange={(e) => setDraft({ ...draft, region: e.target.value })} placeholder="Region" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input value={draft.aor_name} onChange={(e) => setDraft({ ...draft, aor_name: e.target.value })} placeholder="AOR name" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                  <input value={draft.aor_contact} onChange={(e) => setDraft({ ...draft, aor_contact: e.target.value })} placeholder="AOR contact" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button onClick={() => saveEdit(b)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-accent-blue/20 border border-accent-blue/50 text-accent-blue disabled:opacity-50">Save</button>
                  <button onClick={() => { setEditingId(null); setDraft(null); setDeleteConfirmId(null); }} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 disabled:opacity-50">Cancel</button>
                  {deleteConfirmId === b.id ? (
                    <>
                      <button onClick={() => deleteBrand(b)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 disabled:opacity-50">Confirm delete</button>
                      <button onClick={() => setDeleteConfirmId(null)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 disabled:opacity-50">Keep</button>
                    </>
                  ) : (
                    <button onClick={() => setDeleteConfirmId(b.id)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-red-500/30 text-red-300 disabled:opacity-50">Delete</button>
                  )}
                </div>
              </div>
            ) : (
              <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-white font-medium">{b.canonical_name}</span>
              <span className="text-xs text-stadium-text/50">
                {b.vertical ?? "—"} · {b.country ?? "—"}
              </span>
            </div>
            {b.aliases.length > 0 && (
              <div className="text-xs text-stadium-text/60 mt-0.5">
                aliases: {b.aliases.join(", ")}
              </div>
            )}
            {(b.aor_name || b.aor_contact) && (
              <div className="text-xs text-stadium-text/50 mt-0.5">
                AOR: {[b.aor_name, b.aor_contact].filter(Boolean).join(" · ")}
              </div>
            )}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// Properties tab
// ============================================================================

function PropertiesTab({
  properties,
  setProperties,
}: {
  properties: Property[];
  setProperties: (p: Property[]) => void;
}) {
  const [name, setName] = useState("");
  const [aliasesRaw, setAliasesRaw] = useState("");
  const [kind, setKind] = useState<PropertyKind>("league");
  const [sport, setSport] = useState<PropertySportCategory | "">("");
  const [geography, setGeography] = useState("");
  const [working, setWorking] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PropertyDraft | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const onCreate = async () => {
    if (name.trim().length === 0) return;
    setWorking(true);
    setErr(null);
    try {
      const res = await fetch("/api/entity-admin/properties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canonical_name: name.trim(),
          aliases: parseAliases(aliasesRaw),
          property_kind: kind,
          sport_category: sport || null,
          geography: geography.trim() || null,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setErr(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
        return;
      }
      const newProperty = j.property as Property;
      setProperties(
        [...properties, newProperty].sort((a, b) =>
          a.canonical_name.localeCompare(b.canonical_name)
        )
      );
      setName("");
      setAliasesRaw("");
      setSport("");
      setGeography("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const saveEdit = async (property: Property) => {
    if (!draft || draft.canonical_name.trim().length === 0) return;
    const previous = properties;
    const optimistic: Property = {
      ...property,
      canonical_name: draft.canonical_name.trim(),
      aliases: parseAliases(draft.aliasesRaw),
      property_kind: draft.property_kind,
      sport_category: draft.sport_category || null,
      geography: draft.geography.trim() || null,
    };
    setWorking(true);
    setErr(null);
    setProperties(previous.map((p) => (p.id === property.id ? optimistic : p)));
    try {
      const res = await fetch(`/api/entity-admin/properties/${property.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          canonical_name: optimistic.canonical_name,
          aliases: optimistic.aliases,
          property_kind: optimistic.property_kind,
          sport_category: optimistic.sport_category,
          geography: optimistic.geography,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      const saved = j.property as Property;
      setProperties(previous.map((p) => (p.id === property.id ? saved : p)).sort((a, b) => a.canonical_name.localeCompare(b.canonical_name)));
      setEditingId(null);
      setDraft(null);
    } catch (e) {
      setProperties(previous);
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const deleteProperty = async (property: Property) => {
    const previous = properties;
    setWorking(true);
    setErr(null);
    setProperties(previous.filter((p) => p.id !== property.id));
    try {
      const res = await fetch(`/api/entity-admin/properties/${property.id}`, { method: "DELETE" });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      setDeleteConfirmId(null);
      if (editingId === property.id) {
        setEditingId(null);
        setDraft(null);
      }
    } catch (e) {
      setProperties(previous);
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-stadium-border bg-stadium-panel/60 p-4 space-y-2">
        <div className="font-display text-sm uppercase tracking-widest text-stadium-text/70">
          New Property
        </div>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Canonical name (e.g. PGA TOUR)"
          className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
        />
        <input
          type="text"
          value={aliasesRaw}
          onChange={(e) => setAliasesRaw(e.target.value)}
          placeholder="Aliases (comma-separated): PGA, PGA Tour"
          className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
        />
        <div className="grid grid-cols-3 gap-2">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as PropertyKind)}
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white"
          >
            {PROPERTY_KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <select
            value={sport}
            onChange={(e) => setSport(e.target.value as PropertySportCategory | "")}
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white"
          >
            <option value="">— sport —</option>
            {SPORT_CATEGORIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={geography}
            onChange={(e) => setGeography(e.target.value)}
            placeholder="Geography"
            className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white placeholder:text-stadium-text/30"
          />
        </div>
        <button
          onClick={onCreate}
          disabled={working || name.trim().length === 0}
          className="text-xs uppercase tracking-widest font-display px-4 py-2 rounded-lg bg-accent-blue/20 border border-accent-blue/50 text-accent-blue hover:bg-accent-blue/30 disabled:opacity-50"
        >
          {working ? "Creating…" : "Create Property"}
        </button>
        {err && (
          <div className="text-xs text-red-300 mt-1">{err}</div>
        )}
      </div>

      <div className="space-y-2">
        <div className="font-display text-sm uppercase tracking-widest text-stadium-text/70 mb-1">
          Existing ({properties.length})
        </div>
        {properties.length === 0 && (
          <div className="text-sm text-stadium-text/60 py-4 text-center">
            No properties yet. Create the first canonical property above.
          </div>
        )}
        {properties.map((p) => (
          <div
            key={p.id}
            onClick={() => {
              if (editingId === p.id) return;
              setEditingId(p.id);
              setDraft(propertyToDraft(p));
              setDeleteConfirmId(null);
              setErr(null);
            }}
            className="rounded-lg border border-stadium-border bg-stadium-panel/40 px-3 py-2 text-sm cursor-pointer hover:border-accent-blue/40"
          >
            {editingId === p.id && draft ? (
              <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
                <input value={draft.canonical_name} onChange={(e) => setDraft({ ...draft, canonical_name: e.target.value })} className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                <input value={draft.aliasesRaw} onChange={(e) => setDraft({ ...draft, aliasesRaw: e.target.value })} className="w-full bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                <div className="grid grid-cols-3 gap-2">
                  <select value={draft.property_kind} onChange={(e) => setDraft({ ...draft, property_kind: e.target.value as PropertyKind })} className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white">
                    {PROPERTY_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                  <select value={draft.sport_category} onChange={(e) => setDraft({ ...draft, sport_category: e.target.value as PropertySportCategory | "" })} className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white">
                    <option value="">— sport —</option>
                    {SPORT_CATEGORIES.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <input value={draft.geography} onChange={(e) => setDraft({ ...draft, geography: e.target.value })} placeholder="Geography" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white" />
                </div>
                <div className="flex gap-2 flex-wrap">
                  <button onClick={() => saveEdit(p)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-accent-blue/20 border border-accent-blue/50 text-accent-blue disabled:opacity-50">Save</button>
                  <button onClick={() => { setEditingId(null); setDraft(null); setDeleteConfirmId(null); }} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 disabled:opacity-50">Cancel</button>
                  {deleteConfirmId === p.id ? (
                    <>
                      <button onClick={() => deleteProperty(p)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 disabled:opacity-50">Confirm delete</button>
                      <button onClick={() => setDeleteConfirmId(null)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-stadium-border text-stadium-text/70 disabled:opacity-50">Keep</button>
                    </>
                  ) : (
                    <button onClick={() => setDeleteConfirmId(p.id)} disabled={working} className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-stadium-bg border border-red-500/30 text-red-300 disabled:opacity-50">Delete</button>
                  )}
                </div>
              </div>
            ) : (
              <>
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-white font-medium">{p.canonical_name}</span>
              <span className="text-xs text-stadium-text/50">
                {p.property_kind} · {p.sport_category ?? "—"} ·{" "}
                {p.geography ?? "—"}
              </span>
            </div>
            {p.aliases.length > 0 && (
              <div className="text-xs text-stadium-text/60 mt-0.5">
                aliases: {p.aliases.join(", ")}
              </div>
            )}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function RightsReviewTab({
  snapshot,
  setSnapshot,
}: {
  snapshot: RightsAdminSnapshot;
  setSnapshot: Dispatch<SetStateAction<RightsAdminSnapshot | null>>;
}) {
  const [workingId, setWorkingId] = useState<string | null>(null);
  const [marketDrafts, setMarketDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const cards = buildRightsAssessmentCards(snapshot);

  const refreshSnapshot = async () => {
    const response = await fetch("/api/entity-admin/rights");
    const body = (await response.json().catch(() => ({}))) as RightsAdminSnapshot & { error?: string };
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    setSnapshot(body);
  };

  const saveMarket = async (signalId: string) => {
    setWorkingId(signalId);
    setError(null);
    try {
      const response = await fetch("/api/entity-admin/rights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_signal_market",
          signal_id: signalId,
          market: marketSelectionValue(marketDrafts[signalId] ?? ""),
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      await refreshSnapshot();
      setMarketDrafts((current) => {
        const next = { ...current };
        delete next[signalId];
        return next;
      });
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setWorkingId(null);
    }
  };

  const review = async (assessmentId: string, decision: "confirm" | "reject") => {
    setWorkingId(assessmentId);
    setError(null);
    try {
      const response = await fetch("/api/entity-admin/rights", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "review_rights_assessment",
          assessment_id: assessmentId,
          decision,
        }),
      });
      const body = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
      await refreshSnapshot();
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : String(reviewError));
    } finally {
      setWorkingId(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl tracking-widest text-white">RIGHTS ASSESSMENT REVIEW</h2>
          <p className="mt-1 text-xs text-stadium-text/60">
            Confirm or reject the rights-conflict axis independently from the existing confusion grade.
          </p>
        </div>
        <span aria-live="polite" className="rounded border border-accent-blue/40 bg-accent-blue/10 px-2 py-1 font-mono text-xs text-accent-blue">
          {snapshot.diagnostics.pending_rights_assessment_count} pending
        </span>
      </div>
      {error && <div role="alert" className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">{error}</div>}
      {cards.length === 0 ? (
        <div className="rounded-xl border border-stadium-border bg-stadium-panel p-5 text-sm text-stadium-muted">
          No rights assessment history is available.
        </div>
      ) : cards.map(({ signal, history, supersededIds }) => {
        const currentAssessment = history.find((assessment) => !supersededIds.has(assessment.id)) ?? history[0];
        const selectedMarket = marketDrafts[signal.id] ?? signal.market ?? "";
        return (
          <article key={signal.id} className="rounded-xl border border-stadium-border bg-stadium-panel p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-white">{signal.ambusher}</div>
                <div className="mt-0.5 text-xs text-stadium-text/60">{signal.headline}</div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-right text-[10px] font-display tracking-widest">
                <div><div className="text-stadium-muted">CONFUSION</div><div className="text-rose-300">{signal.grade}</div></div>
                <div><div className="text-stadium-muted">RIGHTS</div><div className="text-accent-gold">{currentAssessment.proposed_strength}</div></div>
              </div>
            </div>

            <div className="mt-4 rounded-lg border border-accent-blue/30 bg-accent-blue/5 p-3">
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <label className="block">
                  <span className="text-[10px] font-display uppercase tracking-widest text-stadium-text/60">
                    Signal market
                  </span>
                  <select
                    aria-label={`Signal market for ${signal.ambusher}`}
                    value={selectedMarket}
                    onChange={(event) => setMarketDrafts((current) => ({
                      ...current,
                      [signal.id]: event.target.value,
                    }))}
                    disabled={workingId !== null}
                    className="mt-1 w-full rounded-lg border border-stadium-border bg-stadium-bg px-3 py-2 text-xs text-white disabled:opacity-50"
                  >
                    <option value="">unknown</option>
                    {snapshot.rights_territories.map((territory) => (
                      <option key={territory} value={territory}>
                        {territory.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={() => void saveMarket(signal.id)}
                  disabled={workingId !== null || selectedMarket === (signal.market ?? "")}
                  className="rounded-lg border border-accent-blue/40 bg-accent-blue/10 px-3 py-2 text-[10px] font-display uppercase tracking-widest text-accent-blue disabled:opacity-50"
                >
                  {workingId === signal.id ? "Saving…" : "Save market"}
                </button>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-amber-200/80">
                Changing the market immediately reassesses this signal. The current assessment is superseded and a new review-pending row returns to this queue for human review.
              </p>
            </div>

            <div className="mt-4 space-y-2">
              {history.map((assessment) => {
                const isSuperseded = supersededIds.has(assessment.id);
                const isCurrentPending = assessment.review_status === "review_pending" && !isSuperseded;
                return (
                  <div
                    key={assessment.id}
                    className={`rounded-lg border p-3 ${
                      isCurrentPending
                        ? "border-accent-gold/40 bg-accent-gold/5"
                        : "border-stadium-border bg-stadium-bg/50"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-display uppercase tracking-widest">
                      <span className="text-accent-gold">{assessment.proposed_strength}</span>
                      <span className={isCurrentPending ? "text-amber-200" : "text-stadium-muted"}>
                        {assessment.review_status.replace(/_/g, " ")}
                      </span>
                      {isSuperseded && (
                        <span className="rounded border border-stadium-border px-1.5 py-0.5 text-stadium-text/50">
                          Superseded
                        </span>
                      )}
                      <span className="ml-auto font-mono normal-case tracking-normal text-stadium-text/40">
                        {fmtTimestamp(assessment.created_at)}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-stadium-text/80">
                      {assessment.reasoning}
                    </p>
                    {isCurrentPending && (
                      <div className="mt-3 flex items-center gap-2">
                        <button type="button" disabled={workingId !== null} onClick={() => void review(assessment.id, "confirm")} className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-[10px] font-display tracking-widest text-emerald-300 disabled:opacity-50">Confirm rights assessment</button>
                        <button type="button" disabled={workingId !== null} onClick={() => void review(assessment.id, "reject")} className="rounded-lg border border-stadium-border bg-stadium-bg px-3 py-1.5 text-[10px] font-display tracking-widest text-stadium-muted disabled:opacity-50">Reject</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </article>
        );
      })}
    </div>
  );
}

// ============================================================================
// Shell
// ============================================================================

export default function EntityAdmin({
  persona,
  initialBrands,
  initialProperties,
  initialQueue,
}: EntityAdminProps) {
  const [tab, setTab] = useState<Tab>("queue");
  const [brands, setBrands] = useState<Brand[]>(initialBrands);
  const [properties, setProperties] = useState<Property[]>(initialProperties);
  const [queue, setQueue] = useState<HydratedReviewRow[]>(initialQueue);
  const [activations, setActivations] = useState<ActivationReviewRow[]>([]);
  const [activationsLoaded, setActivationsLoaded] = useState(false);
  const [rightsSnapshot, setRightsSnapshot] = useState<RightsAdminSnapshot | null>(null);
  const [brandPrefill, setBrandPrefill] = useState<string | null>(null);
  const [tabLoading, setTabLoading] = useState<Tab | null>(null);
  const [tabErr, setTabErr] = useState<string | null>(null);

  const refetchTab = async (next: Tab) => {
    setTabLoading(next);
    setTabErr(null);
    try {
      const url =
        next === "queue"
          ? "/api/entity-admin/review-queue?status=pending"
          : next === "activations"
            ? "/api/entity-admin/activations?status=pending"
          : next === "brands"
            ? "/api/entity-admin/brands"
            : next === "properties"
              ? "/api/entity-admin/properties"
              : "/api/entity-admin/rights";
      const res = await fetch(url);
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof j.error === "string" ? j.error : `HTTP ${res.status}`);
      if (next === "queue") setQueue((j.entries as HydratedReviewRow[]) || []);
      if (next === "activations") {
        setActivations((j.entries as ActivationReviewRow[]) || []);
        setActivationsLoaded(true);
      }
      if (next === "brands") setBrands((j.brands as Brand[]) || []);
      if (next === "properties") setProperties((j.properties as Property[]) || []);
      if (next === "rights") setRightsSnapshot(j as unknown as RightsAdminSnapshot);
    } catch (e) {
      setTabErr(e instanceof Error ? e.message : String(e));
    } finally {
      setTabLoading(null);
    }
  };

  const activateTab = (next: Tab) => {
    setTab(next);
    void refetchTab(next);
  };

  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-baseline justify-between mb-6">
          <h1 className="font-display text-3xl tracking-wide text-white">
            ENTITY ADMIN
          </h1>
          <Link
            href="/"
            className="text-[11px] uppercase tracking-widest font-display text-stadium-text/60 hover:text-white"
          >
            ← DeepIntel
          </Link>
        </div>

        <p className="text-sm text-stadium-text/70 mb-6">
          Curate Brand, Property, and Sponsorship records. New signals
          from the reasoner land in the review queue; auto-linked rows
          are recorded for audit even when the resolver was confident.
          Signed in as <span className="font-mono">{persona}</span>.
        </p>

        <div className="flex gap-1 mb-4 border-b border-stadium-border">
          {(
            [
              { id: "queue" as const, label: `Review Queue (${queue.length})` },
              {
                id: "activations" as const,
                label: activationsLoaded ? `Activations (${activations.length})` : "Activations",
              },
              { id: "brands" as const, label: `Brands (${brands.length})` },
              { id: "properties" as const, label: `Properties (${properties.length})` },
              {
                id: "rights" as const,
                label: rightsSnapshot
                  ? `Rights (${rightsSnapshot.diagnostics.pending_rights_assessment_count})`
                  : "Rights",
              },
            ]
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => activateTab(t.id)}
              className={`px-4 py-2 text-xs uppercase tracking-widest font-display border-b-2 -mb-px transition-colors ${
                tab === t.id
                  ? "border-accent-blue text-accent-blue"
                  : "border-transparent text-stadium-text/60 hover:text-white"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tabErr && (
          <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs px-3 py-2">
            {tabErr}
          </div>
        )}
        {tabLoading === tab && (
          <div className="mb-4 text-xs text-stadium-text/50 italic">Refreshing…</div>
        )}

        {tab === "queue" && (
          <ReviewQueueTab
            rows={queue}
            setRows={setQueue}
            brands={brands}
            properties={properties}
            onCreateBrandFromCandidate={(candidateName) => {
              setBrandPrefill(candidateName);
              activateTab("brands");
            }}
          />
        )}
        {tab === "activations" && (
          <ActivationsTab
            rows={activations}
            setRows={setActivations}
          />
        )}
        {tab === "brands" && (
          <BrandsTab
            brands={brands}
            setBrands={setBrands}
            prefillName={brandPrefill}
            onPrefillUsed={() => setBrandPrefill(null)}
          />
        )}
        {tab === "properties" && (
          <PropertiesTab
            properties={properties}
            setProperties={setProperties}
          />
        )}
        {tab === "rights" && rightsSnapshot && (
          <RightsReviewTab snapshot={rightsSnapshot} setSnapshot={setRightsSnapshot} />
        )}
      </div>
    </main>
  );
}
