"use client";

// Order 6 P6-3 - People / Relationship review surface.

import Link from "next/link";
import { useState } from "react";

import type {
  AccountPerson,
  PersonaId,
  RelationshipConfidenceBand,
  RelationshipKind,
  RelationshipReviewQueueRow,
} from "@/types";

export interface PeopleAdminQueueRow extends RelationshipReviewQueueRow {
  item: {
    headline: string | null;
    source_name: string | null;
    source_category: string | null;
    published_at: string | null;
  } | null;
  candidate_person: {
    full_name: string | null;
    title: string | null;
    current_title: string | null;
  } | null;
  subject_person: {
    full_name: string | null;
    title: string | null;
    current_title: string | null;
  } | null;
  object_person: {
    full_name: string | null;
    title: string | null;
    current_title: string | null;
  } | null;
  object_account: { canonical_name: string | null } | null;
  object_brand: { canonical_name: string | null } | null;
  object_property: { canonical_name: string | null } | null;
}

export interface PeopleAdminPersonRow extends AccountPerson {
  account: { canonical_name: string | null } | null;
}

interface PeopleAdminProps {
  persona: PersonaId;
  initialQueue: PeopleAdminQueueRow[];
  initialPeople: PeopleAdminPersonRow[];
}

type Tab = "queue" | "people";
type QueueStatus = "pending" | "all" | "rejected" | "needs_more_evidence";

const RELATIONSHIP_KINDS: RelationshipKind[] = [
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
];

interface OverrideDraft {
  person_id: string;
  account_id: string;
  full_name: string;
  title: string;
  public_profile_url: string;
  relationship_kind: RelationshipKind | "";
  subject_person_id: string;
  object_person_id: string;
  object_account_id: string;
  object_brand_id: string;
  object_property_id: string;
  reason: string;
}

function emptyDraft(row?: PeopleAdminQueueRow): OverrideDraft {
  return {
    person_id: row?.candidate_person_id ?? "",
    account_id:
      row?.candidate_account_person_account_id ??
      row?.candidate_account_id ??
      row?.candidate_object_account_id ??
      "",
    full_name: row?.candidate_full_name ?? "",
    title: row?.candidate_title ?? "",
    public_profile_url:
      row?.candidate_public_profile_url ?? row?.candidate_linkedin_url ?? "",
    relationship_kind: row?.candidate_relationship_kind ?? "",
    subject_person_id:
      row?.candidate_subject_person_id ?? row?.candidate_person_id ?? "",
    object_person_id: row?.candidate_object_person_id ?? "",
    object_account_id: row?.candidate_object_account_id ?? "",
    object_brand_id: row?.candidate_object_brand_id ?? "",
    object_property_id: row?.candidate_object_property_id ?? "",
    reason: "",
  };
}

function fmtDate(value: string | null): string {
  if (!value) return "-";
  try {
    return new Date(value).toLocaleDateString();
  } catch {
    return value;
  }
}

function confidenceLabel(value: number | null): string {
  if (value === null || value === undefined) return "-";
  return `${Math.round(value * 100)}%`;
}

function bandClass(band: RelationshipConfidenceBand | null): string {
  if (band === "high") return "border-emerald-400/50 text-emerald-200 bg-emerald-500/10";
  if (band === "medium") return "border-accent-blue/50 text-accent-blue bg-accent-blue/10";
  if (band === "low") return "border-yellow-400/50 text-yellow-200 bg-yellow-500/10";
  return "border-red-400/40 text-red-200 bg-red-500/10";
}

function compactId(id: string | null): string {
  return id ? id.slice(0, 8) : "-";
}

function edgeObjectLabel(row: PeopleAdminQueueRow): string {
  if (row.object_person?.full_name) return row.object_person.full_name;
  if (row.object_account?.canonical_name) return row.object_account.canonical_name;
  if (row.object_brand?.canonical_name) return row.object_brand.canonical_name;
  if (row.object_property?.canonical_name) return row.object_property.canonical_name;
  if (row.candidate_object_person_id) return compactId(row.candidate_object_person_id);
  if (row.candidate_object_account_id) return compactId(row.candidate_object_account_id);
  if (row.candidate_object_brand_id) return compactId(row.candidate_object_brand_id);
  if (row.candidate_object_property_id) return compactId(row.candidate_object_property_id);
  return "-";
}

function requestBody(action: string, draft: OverrideDraft): Record<string, unknown> {
  const body: Record<string, unknown> = { action };
  for (const [key, value] of Object.entries(draft)) {
    if (key === "reason") continue;
    if (value) body[key] = value;
  }
  if ((action === "reject" || action === "needs_more_evidence") && draft.reason) {
    body.reason = draft.reason;
  }
  return body;
}

function QueueRow({
  row,
  onAction,
  working,
}: {
  row: PeopleAdminQueueRow;
  onAction: (row: PeopleAdminQueueRow, action: string, draft: OverrideDraft) => void;
  working: string | null;
}) {
  const [draft, setDraft] = useState<OverrideDraft>(() => emptyDraft(row));
  const personLabel =
    row.candidate_person?.full_name ??
    row.subject_person?.full_name ??
    row.candidate_full_name ??
    compactId(row.candidate_person_id);
  const edgeLabel = row.candidate_relationship_kind
    ? `${row.candidate_relationship_kind} -> ${edgeObjectLabel(row)}`
    : "-";
  const isWorking = working === row.id;

  const update = (patch: Partial<OverrideDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };

  return (
    <div className="rounded-lg border border-stadium-border bg-stadium-panel/60 p-4 space-y-3">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-widest text-stadium-text/40">
            {row.item?.source_category ?? "source"} - {fmtDate(row.item?.published_at ?? null)}
          </div>
          <div className="text-sm text-white font-medium leading-snug mt-1">
            {row.item?.headline ?? row.source_label ?? "Relationship candidate"}
          </div>
          <div className="text-xs text-stadium-text/60 mt-1 break-words">
            {row.source_label}
            {row.source_url ? ` - ${row.source_url}` : ""}
            {row.source_accessed_at ? ` - accessed ${fmtDate(row.source_accessed_at)}` : ""}
          </div>
        </div>
        <span
          className={`shrink-0 text-[10px] uppercase tracking-widest border rounded-lg px-2 py-1 ${bandClass(row.confidence_band)}`}
        >
          {row.confidence_band ?? "refuse"}
        </span>
      </div>

      <div className="grid md:grid-cols-3 gap-3 text-xs">
        <div>
          <div className="text-stadium-text/40 uppercase tracking-widest mb-1">Person</div>
          <div className="text-stadium-text">{personLabel}</div>
          <div className="text-stadium-text/50">
            {row.candidate_title ?? row.candidate_person?.current_title ?? row.candidate_person?.title ?? "-"}
          </div>
        </div>
        <div>
          <div className="text-stadium-text/40 uppercase tracking-widest mb-1">Edge</div>
          <div className="text-stadium-text">{edgeLabel}</div>
          <div className="text-stadium-text/50">
            {confidenceLabel(row.candidate_relationship_confidence)}
          </div>
        </div>
        <div>
          <div className="text-stadium-text/40 uppercase tracking-widest mb-1">Evidence</div>
          <div className="text-stadium-text/70 leading-relaxed">
            {row.candidate_evidence_snippet ?? row.llm_rationale ?? row.refusal_reason ?? "-"}
          </div>
        </div>
      </div>

      <details className="rounded-lg border border-stadium-border bg-stadium-bg/50 p-3">
        <summary className="cursor-pointer text-[11px] uppercase tracking-widest font-display text-stadium-text/70">
          Overrides
        </summary>
        <div className="grid md:grid-cols-2 gap-2 mt-3">
          <input value={draft.person_id} onChange={(e) => update({ person_id: e.target.value })} placeholder="person_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.account_id} onChange={(e) => update({ account_id: e.target.value })} placeholder="account_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.full_name} onChange={(e) => update({ full_name: e.target.value })} placeholder="full_name" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.title} onChange={(e) => update({ title: e.target.value })} placeholder="title" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.public_profile_url} onChange={(e) => update({ public_profile_url: e.target.value })} placeholder="public_profile_url" className="md:col-span-2 bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <select value={draft.relationship_kind} onChange={(e) => update({ relationship_kind: e.target.value as RelationshipKind | "" })} className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white">
            <option value="">relationship_kind</option>
            {RELATIONSHIP_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
          <input value={draft.subject_person_id} onChange={(e) => update({ subject_person_id: e.target.value })} placeholder="subject_person_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.object_person_id} onChange={(e) => update({ object_person_id: e.target.value, object_account_id: "", object_brand_id: "", object_property_id: "" })} placeholder="object_person_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.object_account_id} onChange={(e) => update({ object_account_id: e.target.value, object_person_id: "", object_brand_id: "", object_property_id: "" })} placeholder="object_account_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.object_brand_id} onChange={(e) => update({ object_brand_id: e.target.value, object_person_id: "", object_account_id: "", object_property_id: "" })} placeholder="object_brand_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.object_property_id} onChange={(e) => update({ object_property_id: e.target.value, object_person_id: "", object_account_id: "", object_brand_id: "" })} placeholder="object_property_id" className="bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
          <input value={draft.reason} onChange={(e) => update({ reason: e.target.value })} placeholder="reason" className="md:col-span-2 bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-xs text-white" />
        </div>
      </details>

      <div className="flex flex-wrap gap-2">
        {(["approve_person", "approve_edge", "approve_both", "needs_more_evidence"] as const).map((action) => (
          <button
            key={action}
            onClick={() => onAction(row, action, draft)}
            disabled={isWorking}
            className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-accent-blue/15 border border-accent-blue/40 text-accent-blue hover:bg-accent-blue/25 disabled:opacity-50"
          >
            {action.replaceAll("_", " ")}
          </button>
        ))}
        <button
          onClick={() => {
            if (window.confirm("Reject this candidate?")) onAction(row, "reject", draft);
          }}
          disabled={isWorking}
          className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 hover:bg-red-500/20 disabled:opacity-50"
        >
          Reject
        </button>
      </div>
    </div>
  );
}

export default function PeopleAdmin({
  persona,
  initialQueue,
  initialPeople,
}: PeopleAdminProps) {
  const [tab, setTab] = useState<Tab>("queue");
  const [queueStatus, setQueueStatus] = useState<QueueStatus>("pending");
  const [queue, setQueue] = useState<PeopleAdminQueueRow[]>(initialQueue);
  const [people, setPeople] = useState<PeopleAdminPersonRow[]>(initialPeople);
  const [search, setSearch] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const refreshQueue = async (status: QueueStatus = queueStatus) => {
    setLoading(true);
    setErr(null);
    try {
      const res = await fetch(`/api/people-admin/review-queue?status=${status}&limit=100`);
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `HTTP ${res.status}`);
      setQueue((json.entries as PeopleAdminQueueRow[]) ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const refreshPeople = async () => {
    setLoading(true);
    setErr(null);
    try {
      const params = new URLSearchParams({ limit: "100" });
      if (search.trim()) params.set("search", search.trim());
      const res = await fetch(`/api/people-admin/people?${params.toString()}`);
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `HTTP ${res.status}`);
      setPeople((json.people as PeopleAdminPersonRow[]) ?? []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const activateTab = (next: Tab) => {
    setTab(next);
    if (next === "queue") void refreshQueue();
    if (next === "people") void refreshPeople();
  };

  const changeQueueStatus = (status: QueueStatus) => {
    setQueueStatus(status);
    void refreshQueue(status);
  };

  const onAction = async (row: PeopleAdminQueueRow, action: string, draft: OverrideDraft) => {
    const previous = queue;
    setWorking(row.id);
    setErr(null);
    if (queueStatus === "pending") {
      setQueue(queue.filter((entry) => entry.id !== row.id));
    } else {
      setQueue(
        queue.map((entry) =>
          entry.id === row.id
            ? { ...entry, review_status: action === "reject" ? "rejected" : action === "needs_more_evidence" ? "needs_more_evidence" : "approved" }
            : entry
        )
      );
    }
    try {
      const res = await fetch(`/api/people-admin/review-queue/${row.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody(action, draft)),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) throw new Error(typeof json.error === "string" ? json.error : `HTTP ${res.status}`);
    } catch (e) {
      setQueue(previous);
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  };

  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-8">
      <div className="max-w-6xl mx-auto">
        <div className="flex items-baseline justify-between mb-6">
          <h1 className="font-display text-3xl tracking-wide text-white">
            PEOPLE ADMIN
          </h1>
          <Link
            href="/"
            className="text-[11px] uppercase tracking-widest font-display text-stadium-text/60 hover:text-white"
          >
            DeepIntel
          </Link>
        </div>

        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex gap-1 border-b border-stadium-border">
            {[
              { id: "queue" as const, label: `Review Queue (${queue.length})` },
              { id: "people" as const, label: `People (${people.length})` },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => activateTab(item.id)}
                className={`px-4 py-2 text-xs uppercase tracking-widest font-display border-b-2 -mb-px transition-colors ${
                  tab === item.id
                    ? "border-accent-blue text-accent-blue"
                    : "border-transparent text-stadium-text/60 hover:text-white"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="text-xs text-stadium-text/50">
            signed in as <span className="font-mono">{persona}</span>
          </div>
        </div>

        {err && (
          <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/40 text-red-300 text-xs px-3 py-2">
            {err}
          </div>
        )}
        {loading && (
          <div className="mb-4 text-xs text-stadium-text/50 italic">Refreshing</div>
        )}

        {tab === "queue" && (
          <div className="space-y-4">
            <div className="flex gap-2">
              {(["pending", "all", "rejected", "needs_more_evidence"] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => changeQueueStatus(status)}
                  className={`text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border ${
                    queueStatus === status
                      ? "border-accent-blue text-accent-blue bg-accent-blue/10"
                      : "border-stadium-border text-stadium-text/60"
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
            {queue.length === 0 ? (
              <div className="text-sm text-stadium-text/60 py-8 text-center">
                No relationship review rows in this view.
              </div>
            ) : (
              <div className="space-y-3">
                {queue.map((row) => (
                  <QueueRow
                    key={row.id}
                    row={row}
                    working={working}
                    onAction={onAction}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {tab === "people" && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void refreshPeople();
                }}
                placeholder="Search name"
                className="w-full max-w-sm bg-stadium-bg border border-stadium-border rounded-lg px-3 py-2 text-sm text-white"
              />
              <button
                onClick={() => refreshPeople()}
                className="text-[10px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg bg-accent-blue/15 border border-accent-blue/40 text-accent-blue"
              >
                Search
              </button>
            </div>
            <div className="grid md:grid-cols-2 gap-3">
              {people.map((person) => (
                <div
                  key={person.id}
                  className="rounded-lg border border-stadium-border bg-stadium-panel/50 p-3"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="text-white font-medium">{person.full_name}</div>
                    <div className="text-xs text-stadium-text/50">{person.seniority ?? "-"}</div>
                  </div>
                  <div className="text-xs text-stadium-text/60 mt-1">
                    {person.current_title ?? person.title ?? "-"}
                  </div>
                  <div className="text-xs text-stadium-text/50 mt-1">
                    {person.account?.canonical_name ?? compactId(person.account_id)}
                  </div>
                  <div className="text-[10px] text-stadium-text/40 mt-2">
                    verified {fmtDate(person.last_verified_at)} - {person.resolution_status}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
