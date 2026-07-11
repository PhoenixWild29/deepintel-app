import { createHash, randomUUID } from "node:crypto";

export interface CuratedWatchlistInput {
  name: string;
  company: string;
  activity_note: string;
  public_source_url: string;
  activity_date: string;
}

export interface WatchlistAccount { id: string; canonical_name: string }

function compact(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function resolveWatchlistAccount(company: string, accounts: WatchlistAccount[]): WatchlistAccount | null {
  const key = compact(company);
  const matches = accounts.filter((account) => compact(account.canonical_name) === key);
  return matches.length === 1 ? matches[0] : null;
}

export function validateCuratedWatchlistInput(value: unknown): CuratedWatchlistInput {
  const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const input: CuratedWatchlistInput = {
    name: typeof body.name === "string" ? body.name.trim() : "",
    company: typeof body.company === "string" ? body.company.trim() : "",
    activity_note: typeof body.activity_note === "string" ? body.activity_note.trim() : "",
    public_source_url: typeof body.public_source_url === "string" ? body.public_source_url.trim() : "",
    activity_date: typeof body.activity_date === "string" ? body.activity_date.trim() : "",
  };
  if (!input.name || input.name.length > 200) throw new Error("name is required and must be at most 200 characters");
  if (!input.company || input.company.length > 200) throw new Error("company is required and must be at most 200 characters");
  if (!input.activity_note || input.activity_note.length > 300) throw new Error("activity_note is required and must be at most 300 characters");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.activity_date) || Number.isNaN(Date.parse(`${input.activity_date}T00:00:00Z`))) {
    throw new Error("activity_date is required in YYYY-MM-DD format");
  }
  let url: URL;
  try { url = new URL(input.public_source_url); } catch { throw new Error("public_source_url must be a valid public HTTP(S) URL"); }
  if (!/^https?:$/.test(url.protocol)) throw new Error("public_source_url must be a valid public HTTP(S) URL");
  if (input.public_source_url.length > 2048) throw new Error("public_source_url must be at most 2048 characters");
  return input;
}

export function buildWatchlistQueueRow(input: CuratedWatchlistInput, account: WatchlistAccount, observedBy: string) {
  const sourceHash = createHash("sha256")
    .update([input.name, input.company, input.activity_note, input.public_source_url, input.activity_date]
      .map((part) => part.trim().toLowerCase()).join("|"))
    .digest("hex");
  return {
    manual_upload_id: `watchlist:${sourceHash.slice(0, 32)}`,
    candidate_account_id: account.id,
    candidate_person_id: null,
    candidate_full_name: input.name,
    candidate_title: null,
    candidate_account_person_account_id: account.id,
    candidate_linkedin_url: null,
    candidate_public_profile_url: input.public_source_url,
    candidate_profile_claims: {
      observation_type: "human_curated_watchlist",
      company_as_entered: input.company,
      activity_note: input.activity_note,
      activity_date: input.activity_date,
      observed_by_persona_id: observedBy,
    },
    candidate_person_confidence: 0.75,
    candidate_evidence_snippet: input.activity_note,
    source_url: input.public_source_url,
    source_label: "Human-curated public watchlist observation",
    source_published_at: `${input.activity_date}T12:00:00.000Z`,
    source_accessed_at: new Date().toISOString(),
    source_hash: sourceHash,
    resolver_used_llm: false,
    candidate_ids_considered: [],
    confidence_band: "medium",
    resolver_correlation_id: `watchlist-${randomUUID()}`,
    review_status: "pending",
  };
}
