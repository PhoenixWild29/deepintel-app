"use client";

// SD-2 admin form + SD-3 tabs (Edit inputs / Version history /
// Diff view). The Edit inputs tab is admin-only; History and Diff
// are visible to admins AND reviewers (Reviewer-only "Approve" /
// "Set as canonical" actions live inside History per spec §4).

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import StrategyAdminHistoryTab from "./StrategyAdminHistoryTab";
import StrategyAdminDiffTab from "./StrategyAdminDiffTab";
import type { PersonaId } from "@/types";

const PER_FIELD_MAX = 4000;
const TOTAL_INPUT_MAX = 30_000;

type InputFieldKey =
  | "certifications"
  | "locations"
  | "capabilities"
  | "tech_stack_and_tools"
  | "pricing_including_surge"
  | "recruiting_ability"
  | "goals_and_expectations";

const FIELD_LABELS: Record<InputFieldKey, { title: string; helper: string }> = {
  certifications: {
    title: "Certifications",
    helper:
      "Industry, regulatory, and partner certifications SportsBiz currently holds.",
  },
  locations: {
    title: "Locations",
    helper:
      "Office locations, regional coverage, time zones SportsBiz operates in.",
  },
  capabilities: {
    title: "Capabilities",
    helper:
      "What SportsBiz can actually do for clients. Concrete services, not aspirational.",
  },
  tech_stack_and_tools: {
    title: "Tech stack and tools",
    helper:
      "Internal tooling and partner-tech integrations the agent can reference.",
  },
  pricing_including_surge: {
    title: "Pricing including surge",
    helper:
      "Pricing model + any surge / peak-event adjustments. Used to ground deal-aware claims.",
  },
  recruiting_ability: {
    title: "Recruiting ability",
    helper:
      "Talent reach: roles SportsBiz can staff, how fast, geographic reach.",
  },
  goals_and_expectations: {
    title: "Goals and expectations",
    helper:
      "Forward-looking — where SportsBiz is heading, what each ICP should expect over the next 12 months.",
  },
};

type FieldValues = Record<InputFieldKey, string>;

function fieldsFromInitial(initial: Record<InputFieldKey, string | null>): FieldValues {
  return {
    certifications: initial.certifications ?? "",
    locations: initial.locations ?? "",
    capabilities: initial.capabilities ?? "",
    tech_stack_and_tools: initial.tech_stack_and_tools ?? "",
    pricing_including_surge: initial.pricing_including_surge ?? "",
    recruiting_ability: initial.recruiting_ability ?? "",
    goals_and_expectations: initial.goals_and_expectations ?? "",
  };
}

interface SubmittedState {
  draftId: string;
  correlationId: string;
  resultHash: string;
  renderedLength: number;
  durationMs: number;
}

interface StrategyAdminProps {
  persona: PersonaId;
  isAdmin: boolean;
  isReviewer: boolean;
  currentVersionNumber: string | null;
  currentVersionId: string;
  initialInputs: Record<InputFieldKey, string | null>;
  complianceBoundary: string;
  seedDetected: boolean;
}

type TabKey = "edit" | "history" | "diff";

export default function StrategyAdmin({
  persona,
  isAdmin,
  isReviewer,
  currentVersionNumber,
  currentVersionId,
  initialInputs,
  complianceBoundary,
  seedDetected,
}: StrategyAdminProps) {
  // Default tab: admins land on Edit, reviewer-only personas land on
  // History (the only place they can act).
  const [activeTab, setActiveTab] = useState<TabKey>(isAdmin ? "edit" : "history");
  const localStorageKey = useMemo(
    () => `strategy-admin-draft-v1-${persona}`,
    [persona]
  );

  const [fields, setFields] = useState<FieldValues>(() =>
    fieldsFromInitial(initialInputs)
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);

  // Load any local draft from a previous session. Server-supplied
  // initialInputs are the baseline; localStorage overrides them when
  // present so the admin doesn't lose in-progress edits.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(localStorageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<FieldValues> | null;
      if (parsed && typeof parsed === "object") {
        setFields((prev) => ({
          ...prev,
          ...Object.fromEntries(
            Object.entries(parsed).filter(([, v]) => typeof v === "string")
          ),
        }));
      }
    } catch {
      // Ignore corrupted localStorage entries.
    }
  }, [localStorageKey]);

  const totalChars = Object.values(fields).reduce(
    (n, v) => n + v.trim().length,
    0
  );

  const onFieldChange = (field: InputFieldKey, value: string) => {
    setFields((prev) => ({ ...prev, [field]: value }));
    if (errorMsg) setErrorMsg(null);
  };

  const onSaveLocal = () => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(localStorageKey, JSON.stringify(fields));
      setSavedAt(Date.now());
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrorMsg(`Local save failed: ${msg}`);
    }
  };

  const onClearLocal = () => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.removeItem(localStorageKey);
      setSavedAt(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrorMsg(`Local clear failed: ${msg}`);
    }
  };

  const onSubmit = async () => {
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const payload: Partial<FieldValues> = {};
      for (const key of Object.keys(fields) as InputFieldKey[]) {
        const trimmed = fields[key].trim();
        if (trimmed.length > 0) payload[key] = trimmed;
      }
      const res = await fetch("/api/strategy-admin/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        const msg =
          (typeof j.error === "string" ? j.error : null) ?? `HTTP ${res.status}`;
        const field = typeof j.field === "string" ? ` (${j.field})` : "";
        setErrorMsg(`Submit failed${field} — ${msg}`);
        return;
      }
      setSubmitted({
        draftId: String(j.draft_id ?? ""),
        correlationId: String(j.correlation_id ?? ""),
        resultHash: String(j.result_hash ?? ""),
        renderedLength: Number(j.rendered_markdown_length ?? 0),
        durationMs: Number(
          (j.agent as Record<string, unknown> | undefined)?.duration_ms ?? 0
        ),
      });
      // Clear local draft on successful submission.
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(localStorageKey);
        } catch {
          // ignore
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrorMsg(`Submit failed — ${msg}`);
    } finally {
      setSubmitting(false);
    }
  };

  const overTotal = totalChars > TOTAL_INPUT_MAX;
  const submitDisabled = submitting || overTotal || submitted !== null;

  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-10">
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h1 className="font-display text-3xl tracking-wide text-white">
              STRATEGY ADMIN
            </h1>
            <p className="text-xs uppercase tracking-wider text-stadium-muted font-mono mt-1">
              Current canonical: {currentVersionNumber ?? "(none)"} ·{" "}
              {currentVersionId.slice(0, 8)}…
            </p>
          </div>
          <Link
            href="/"
            className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-panel transition-colors"
          >
            ← DeepIntel
          </Link>
        </div>

        <div className="flex items-center gap-2 flex-wrap border-b border-stadium-border pb-2">
          {isAdmin && (
            <TabButton
              label="Edit inputs"
              active={activeTab === "edit"}
              onClick={() => setActiveTab("edit")}
            />
          )}
          <TabButton
            label="Version history"
            active={activeTab === "history"}
            onClick={() => setActiveTab("history")}
          />
          <TabButton
            label="Diff view"
            active={activeTab === "diff"}
            onClick={() => setActiveTab("diff")}
          />
          <span className="ml-auto text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
            persona: {persona} · {isAdmin ? "admin" : ""}
            {isAdmin && isReviewer ? "+" : ""}
            {isReviewer ? "reviewer" : ""}
          </span>
        </div>

        {activeTab === "history" && (
          <StrategyAdminHistoryTab isReviewer={isReviewer} />
        )}

        {activeTab === "diff" && (
          <StrategyAdminDiffTab initialCanonicalId={currentVersionId} />
        )}

        {activeTab === "edit" && isAdmin && seedDetected && (
          <div className="bg-amber-500/10 border border-amber-500/40 text-amber-200 rounded-xl p-4 text-sm">
            The current canonical version was seeded from the Plan extract; the
            seven capability fields below were not preserved as structured
            inputs. Replace each with real content before submitting for
            review.
          </div>
        )}

        {activeTab === "edit" && isAdmin && (submitted ? (
          <div className="bg-emerald-500/10 border border-emerald-500/40 text-emerald-200 rounded-xl p-5 space-y-2 text-sm">
            <div className="font-display text-lg tracking-widest text-white">
              DRAFT SUBMITTED
            </div>
            <div>Pending Reviewer approval. SD-3 will surface the version-history list where a Reviewer picks one to set canonical.</div>
            <div className="text-xs uppercase tracking-wider text-emerald-300/80 font-mono pt-1 space-y-0.5">
              <div>draft id: {submitted.draftId}</div>
              <div>correlation id: {submitted.correlationId}</div>
              <div>result hash: {submitted.resultHash}</div>
              <div>
                rendered: {submitted.renderedLength} chars · {submitted.durationMs}ms
              </div>
            </div>
          </div>
        ) : (
          <>
            {(Object.keys(FIELD_LABELS) as InputFieldKey[]).map((field) => {
              const value = fields[field];
              const length = value.length;
              const overField = length > PER_FIELD_MAX;
              return (
                <div
                  key={field}
                  className="bg-stadium-panel border border-stadium-border rounded-xl p-5"
                >
                  <div className="flex items-baseline justify-between mb-1.5 flex-wrap gap-2">
                    <h2 className="font-display text-base tracking-widest text-white">
                      {FIELD_LABELS[field].title.toUpperCase()}
                    </h2>
                    <span
                      className={`text-[10px] uppercase tracking-wider font-mono ${
                        overField
                          ? "text-red-300"
                          : "text-stadium-muted"
                      }`}
                    >
                      {length}/{PER_FIELD_MAX}
                    </span>
                  </div>
                  <p className="text-xs text-stadium-text/70 mb-3">
                    {FIELD_LABELS[field].helper}
                  </p>
                  <textarea
                    value={value}
                    onChange={(e) => onFieldChange(field, e.target.value)}
                    rows={5}
                    disabled={submitting}
                    className="w-full bg-stadium-bg/60 border border-stadium-border rounded-lg p-3 text-sm text-stadium-text/90 focus:outline-none focus:border-accent-blue/60 font-mono"
                  />
                </div>
              );
            })}

            <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5">
              <div className="flex items-baseline justify-between mb-2">
                <h2 className="font-display text-base tracking-widest text-white">
                  COMPLIANCE AND PRIVACY BOUNDARY
                </h2>
                <span className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                  Read-only
                </span>
              </div>
              <p className="text-xs text-stadium-text/70 mb-3">
                Steve&apos;s May 4 directive. Cannot be edited through this surface;
                inherited verbatim into every submitted draft.
              </p>
              <pre className="whitespace-pre-wrap text-xs text-stadium-text/80 bg-stadium-bg/60 border border-stadium-border rounded-lg p-3 font-mono">
                {complianceBoundary}
              </pre>
            </div>

            <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5">
              <div className="flex items-center justify-between flex-wrap gap-3 mb-3">
                <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono">
                  Total: {totalChars}/{TOTAL_INPUT_MAX}
                  {overTotal ? " — over the cap, reduce before submitting" : ""}
                </div>
                {savedAt && (
                  <div className="text-[10px] uppercase tracking-wider text-emerald-300 font-mono">
                    Local draft saved · {new Date(savedAt).toLocaleTimeString()}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={onSaveLocal}
                  disabled={submitting}
                  className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-text hover:bg-stadium-bg/60 transition-colors disabled:opacity-50"
                >
                  Save draft locally
                </button>
                <button
                  type="button"
                  onClick={onClearLocal}
                  disabled={submitting}
                  className="text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border border-stadium-border text-stadium-muted hover:bg-stadium-bg/60 transition-colors disabled:opacity-50"
                >
                  Clear local draft
                </button>
                <button
                  type="button"
                  onClick={onSubmit}
                  disabled={submitDisabled}
                  className={`text-[11px] uppercase tracking-widest font-display px-4 py-2 rounded-lg border transition-colors ${
                    submitDisabled
                      ? "bg-stadium-bg border-stadium-border text-stadium-muted opacity-50 cursor-not-allowed"
                      : "bg-accent-blue text-stadium-bg border-accent-blue hover:bg-cyan-400"
                  }`}
                >
                  {submitting ? "Submitting…" : "Submit for Reviewer approval"}
                </button>
              </div>
              <div className="text-[10px] uppercase tracking-wider text-stadium-muted font-mono mt-3 italic">
                &quot;Save draft locally&quot; persists to your browser only.
                &quot;Submit for Reviewer approval&quot; runs the Strategy Dev Agent
                and writes a draft row pending Reviewer approval.
              </div>
            </div>
          </>
        ))}

        {activeTab === "edit" && !isAdmin && (
          <div className="bg-stadium-panel border border-stadium-border rounded-xl p-5 text-sm text-stadium-text/70">
            Editing inputs is restricted to admin-role personas. Switch to
            Version history or Diff view.
          </div>
        )}

        {errorMsg && (
          <div className="bg-red-500/10 border border-red-500/40 text-red-300 rounded-xl p-4 text-sm">
            {errorMsg}
          </div>
        )}
      </div>
    </main>
  );
}

function TabButton({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-[11px] uppercase tracking-widest font-display px-3 py-1.5 rounded-lg border transition-colors ${
        active
          ? "bg-accent-blue text-stadium-bg border-accent-blue"
          : "border-stadium-border text-stadium-muted hover:bg-stadium-bg/60"
      }`}
    >
      {label}
    </button>
  );
}
