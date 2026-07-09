// /brand/[id] — Order 5 BP-4 public Brand detail page.
//
// Auth-gated by middleware. Server-rendered: hydrates the brand
// detail + sponsorships + recent signals so the client renders with
// content on first paint. Soft-deleted brands → 404.

import { notFound, redirect } from "next/navigation";
import Link from "next/link";

import { getSessionPersona } from "@/lib/auth";
import {
  getBrandActivationSection,
  getBrandDetail,
  getBrandPeopleSection,
  type EntityActivationSection,
  type EntityPeopleSection,
} from "@/lib/brand-property-store";
import { isStrategyAdmin, isStrategyReviewer } from "@/lib/strategy-roles";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fmtCurrency(value: number | null, currency: string | null): string {
  if (value === null) return "Undisclosed";
  const cur = currency ?? "USD";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: cur,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function fmtDateRange(start: string | null, end: string | null): string {
  if (!start && !end) return "—";
  const startYear = start ? new Date(start).getUTCFullYear() : "?";
  const endYear = end ? new Date(end).getUTCFullYear() : "open";
  return `${startYear} to ${endYear}`;
}

function fmtTimestamp(ts: string | null): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleDateString();
  } catch {
    return ts;
  }
}

function fmtKind(value: string): string {
  return value.replace(/_/g, " ");
}

function PeopleWarmPathsSection({
  data,
  showPending,
}: {
  data: EntityPeopleSection;
  showPending: boolean;
}) {
  const hasRows = data.people.length > 0 || data.relationships.length > 0;
  return (
    <section className="mb-8">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-display text-sm uppercase tracking-widest text-stadium-text/70">
          People and warm paths
        </h2>
        {showPending && data.pending_candidate_count > 0 && (
          <span className="text-[10px] uppercase tracking-widest text-yellow-200 border border-yellow-400/40 rounded px-2 py-0.5">
            {data.pending_candidate_count} pending
          </span>
        )}
      </div>
      {!hasRows ? (
        <div className="text-sm text-stadium-text/60 py-4 text-center rounded-lg border border-stadium-border bg-stadium-panel/40">
          No public decision-maker paths are recorded for this brand yet.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          <div className="rounded-lg border border-stadium-border bg-stadium-panel/50 p-3">
            <div className="text-[10px] uppercase tracking-widest text-stadium-text/40 mb-2">
              Known decision-makers
            </div>
            {data.people.length === 0 ? (
              <div className="text-xs text-stadium-text/50">No canonical people yet.</div>
            ) : (
              <div className="space-y-2">
                {data.people.map((person) => (
                  <div key={person.id} className="border-b border-stadium-border/60 last:border-b-0 pb-2 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="text-sm text-white">{person.full_name}</div>
                      {person.seniority && (
                        <span className="text-[10px] uppercase tracking-widest text-accent-blue">
                          {person.seniority}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-stadium-text/60">
                      {person.title ?? "Role on file"}
                    </div>
                    {(person.primary_source_label || person.primary_source_url) && (
                      <div className="text-[10px] text-stadium-text/40 break-words mt-1">
                        Source: {person.primary_source_label ?? "profile source"}
                        {person.primary_source_url ? ` (${person.primary_source_url})` : ""}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-stadium-border bg-stadium-panel/50 p-3">
            <div className="text-[10px] uppercase tracking-widest text-stadium-text/40 mb-2">
              Reviewed relationships
            </div>
            {data.relationships.length === 0 ? (
              <div className="text-xs text-stadium-text/50">No reviewed relationship edges yet.</div>
            ) : (
              <div className="space-y-2">
                {data.relationships.map((rel) => (
                  <div key={rel.id} className="border-b border-stadium-border/60 last:border-b-0 pb-2 last:pb-0">
                    <div className="text-sm text-white">
                      {rel.person_name}{" -> "}{rel.target_label}
                    </div>
                    <div className="text-xs text-stadium-text/60">
                      {fmtKind(rel.relationship_kind)} - {rel.relationship_strength}
                    </div>
                    {rel.source_quote && (
                      <div className="text-xs text-stadium-text/70 mt-1">
                        Evidence: {rel.source_quote}
                      </div>
                    )}
                    <div className="text-[10px] text-stadium-text/40 break-words mt-1">
                      Source: {rel.source_label ?? "relationship source"}
                      {rel.source_url ? ` (${rel.source_url})` : ""}
                      {rel.source_accessed_at ? ` - ${fmtTimestamp(rel.source_accessed_at)}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function ActivationAssetsSection({
  data,
  showPending,
}: {
  data: EntityActivationSection;
  showPending: boolean;
}) {
  const sponsored = data.confirmed.filter((row) => !row.is_ambush_candidate);
  const ambush = data.confirmed.filter((row) => row.is_ambush_candidate);
  const hasRows = data.confirmed.length > 0;

  const renderRow = (row: EntityActivationSection["confirmed"][number]) => (
    <div
      key={row.id}
      className="rounded-lg border border-stadium-border bg-stadium-panel/50 p-3"
    >
      <div className="flex items-start justify-between gap-3 mb-2">
        <div className="min-w-0">
          <div className="text-sm text-white leading-snug">{row.headline}</div>
          <div className="text-xs text-stadium-text/60 mt-0.5">
            {row.property_canonical_name ? (
              <Link href={`/property/${row.property_id}`} className="hover:text-accent-blue">
                {row.property_canonical_name}
              </Link>
            ) : (
              "Property on file"
            )}
            {" | "}
            {fmtKind(row.asset_kind)}
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div
            className={`text-[10px] uppercase tracking-widest rounded px-2 py-0.5 border ${
              row.is_ambush_candidate
                ? "border-amber-500/40 text-accent-gold bg-amber-500/10"
                : "border-emerald-500/40 text-emerald-300 bg-emerald-500/10"
            }`}
          >
            {row.is_ambush_candidate ? "Ambush" : "Sponsored"}
          </div>
          <div className="text-[10px] text-stadium-text/40 mt-1">
            {(row.confidence * 100).toFixed(0)}% confidence
          </div>
        </div>
      </div>
      <p className="text-xs text-stadium-text/70 leading-relaxed mb-2">{row.summary}</p>
      <div className="text-xs text-stadium-text/60 mb-1">
        {row.sponsorship_id
          ? `Sponsorship: ${row.sponsorship_designation_text ?? fmtKind(row.sponsorship_designation ?? "on_file")}`
          : "no known sponsorship on record"}
        {row.sponsorship_status ? ` (${row.sponsorship_status})` : ""}
      </div>
      <div className="text-[10px] text-stadium-text/40 break-words">
        Source:{" "}
        <a href={row.source_url} target="_blank" rel="noopener noreferrer" className="hover:text-accent-blue">
          {row.source_label}
        </a>
        {" | "}
        accessed {fmtTimestamp(row.source_accessed_at)}
        {row.observed_at ? ` | observed ${fmtTimestamp(row.observed_at)}` : ""}
      </div>
    </div>
  );

  return (
    <section className="mb-8">
      <div className="flex items-center justify-between gap-3 mb-3">
        <h2 className="font-display text-sm uppercase tracking-widest text-stadium-text/70">
          Activation assets
        </h2>
        {showPending && data.pending_candidate_count > 0 && (
          <span className="text-[10px] uppercase tracking-widest text-yellow-200 border border-yellow-400/40 rounded px-2 py-0.5">
            {data.pending_candidate_count} pending
          </span>
        )}
      </div>
      {!hasRows ? (
        <div className="text-sm text-stadium-text/60 py-4 text-center rounded-lg border border-stadium-border bg-stadium-panel/40">
          No activation signals are confirmed for this brand yet.
        </div>
      ) : (
        <div className="space-y-4">
          {sponsored.length > 0 && (
            <div className="space-y-2">{sponsored.map(renderRow)}</div>
          )}
          {ambush.length > 0 && (
            <div>
              <div className="text-[10px] uppercase tracking-widest text-accent-gold mb-2">
                Potential ambush signals
              </div>
              <div className="space-y-2">{ambush.map(renderRow)}</div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default async function BrandDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const persona = await getSessionPersona();
  if (!persona) redirect("/login");

  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  let detail: Awaited<ReturnType<typeof getBrandDetail>>;
  try {
    detail = await getBrandDetail(id);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[brand_detail_page] getBrandDetail failed:`, msg);
    detail = null;
  }
  if (!detail) notFound();

  const { brand, sponsorships, recent_signals } = detail;
  const showPendingPeople = isStrategyAdmin(persona) || isStrategyReviewer(persona);
  const peopleSection = await getBrandPeopleSection(id, {
    includePendingCount: showPendingPeople,
  });
  const activationSection = await getBrandActivationSection(id, {
    includePendingCount: showPendingPeople,
  });
  const activeCount = sponsorships.filter((s) => s.status === "active").length;
  const rumoredCount = sponsorships.filter((s) => s.status === "rumored").length;

  return (
    <main className="min-h-screen bg-stadium-bg text-stadium-text px-6 py-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-baseline justify-between mb-6">
          <div>
            <Link
              href="/"
              className="text-[11px] uppercase tracking-widest font-display text-stadium-text/60 hover:text-white inline-block mb-3"
            >
              ← DeepIntel
            </Link>
            <h1 className="font-display text-3xl tracking-wide text-white">
              {brand.canonical_name.toUpperCase()}
            </h1>
            <p className="text-sm text-stadium-text/70 mt-1">
              {brand.vertical ?? "—"}
              {brand.country ? ` · ${brand.country}` : ""}
              {brand.aor_name ? ` · AOR: ${brand.aor_name}` : ""}
            </p>
            {brand.aliases.length > 0 && (
              <p className="text-xs text-stadium-text/50 mt-1">
                aliases: {brand.aliases.join(", ")}
              </p>
            )}
          </div>
        </div>

        <section className="mb-8">
          <h2 className="font-display text-sm uppercase tracking-widest text-stadium-text/70 mb-3">
            Sponsorships ({activeCount} active, {rumoredCount} rumored)
          </h2>
          {sponsorships.length === 0 ? (
            <div className="text-sm text-stadium-text/60 py-4 text-center rounded-lg border border-stadium-border bg-stadium-panel/40">
              No sponsorships recorded for this brand yet.
            </div>
          ) : (
            <div className="space-y-2">
              {sponsorships.map((s) => (
                <div
                  key={s.id}
                  className="rounded-lg border border-stadium-border bg-stadium-panel/60 p-3 grid grid-cols-12 gap-3 items-baseline"
                >
                  <Link
                    href={`/property/${s.property_id}`}
                    className="col-span-4 text-white font-medium hover:text-accent-blue truncate"
                    title={s.property_canonical_name}
                  >
                    {s.property_canonical_name}
                  </Link>
                  <div className="col-span-3 text-xs text-stadium-text/70">
                    {s.designation_text ?? s.designation.replace(/_/g, " ")}
                  </div>
                  <div className="col-span-2 text-xs text-stadium-text/70">
                    {fmtDateRange(s.start_date, s.end_date)}
                  </div>
                  <div className="col-span-2 text-xs text-stadium-text/70 text-right">
                    {fmtCurrency(s.annual_value, s.currency)}
                  </div>
                  <div className="col-span-1 text-[10px] uppercase tracking-widest text-stadium-text/50 text-right">
                    {s.status}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <PeopleWarmPathsSection
          data={peopleSection}
          showPending={showPendingPeople}
        />

        <ActivationAssetsSection
          data={activationSection}
          showPending={showPendingPeople}
        />

        <section>
          <h2 className="font-display text-sm uppercase tracking-widest text-stadium-text/70 mb-3">
            Recent signals ({recent_signals.length})
          </h2>
          {recent_signals.length === 0 ? (
            <div className="text-sm text-stadium-text/60 py-4 text-center rounded-lg border border-stadium-border bg-stadium-panel/40">
              No source signals on file for this brand yet.
            </div>
          ) : (
            <div className="space-y-2">
              {recent_signals.map((sig) => (
                <div
                  key={sig.item_id}
                  className="rounded-lg border border-stadium-border bg-stadium-panel/40 p-3"
                >
                  <div className="flex items-baseline justify-between gap-3 mb-1">
                    <div className="text-xs uppercase tracking-widest text-stadium-text/40">
                      {sig.source_category} · {sig.source_name ?? "—"} ·{" "}
                      {fmtTimestamp(sig.published_at)}
                    </div>
                    <div className="text-[10px] uppercase tracking-widest text-stadium-text/40">
                      {sig.severity}
                    </div>
                  </div>
                  <div className="text-sm text-white leading-snug">
                    {sig.headline}
                  </div>
                  {sig.ai_summary && (
                    <div className="text-xs text-stadium-text/70 mt-1 leading-relaxed">
                      {sig.ai_summary}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
