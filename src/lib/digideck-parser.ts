import { createHash } from "node:crypto";

export const DIGIDECK_PARSER_VERSION = "synthetic-v1";

export interface DigideckPageDwell {
  page_number: number;
  page_title: string | null;
  dwell_seconds: number;
}

export interface ParsedDigideckSignal {
  external_id: string;
  source_category: "digideck";
  recipient_name: string | null;
  recipient_email: string | null;
  company_name: string | null;
  deck_name: string;
  deck_version: string | null;
  viewed_at: string;
  total_dwell_seconds: number;
  page_dwell: DigideckPageDwell[];
  parser_version: string;
  raw_message_hash: string;
}

export class DigideckParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DigideckParseError";
  }
}

function field(body: string, labels: string[]): string | null {
  for (const label of labels) {
    const match = body.match(new RegExp(`^\\s*(?:${label})\\s*:\\s*(.+?)\\s*$`, "im"));
    if (match?.[1]) return match[1].trim();
  }
  return null;
}

function parseRecipient(raw: string | null): { name: string | null; email: string | null } {
  if (!raw) return { name: null, email: null };
  const email = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0].toLowerCase() ?? null;
  const name = raw
    .replace(/<[^>]+>/g, "")
    .replace(email ?? "", "")
    .replace(/[()<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim() || null;
  return { name, email };
}

export function dwellSeconds(raw: string): number | null {
  const value = raw.trim().toLowerCase();
  const clock = value.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (clock) return Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
  const words = value.match(/^(?:(\d+)\s*(?:m|min|minutes?))?\s*(?:(\d+)\s*(?:s|sec|seconds?))?$/);
  if (words && (words[1] || words[2])) return Number(words[1] ?? 0) * 60 + Number(words[2] ?? 0);
  const seconds = value.match(/^(\d+)\s*(?:s|sec|seconds?)$/);
  return seconds ? Number(seconds[1]) : null;
}

function parsePages(body: string): DigideckPageDwell[] {
  const pages: DigideckPageDwell[] = [];
  const linePattern = /^\s*(?:page\s*)?(\d{1,3})[.):\-]\s*(.*?)\s*(?:—|–|\||\s-\s)\s*(\d+(?::\d{1,2}){1,2}|\d+\s*(?:m|min|minutes?)(?:\s*\d+\s*(?:s|sec|seconds?))?|\d+\s*(?:s|sec|seconds?))\s*$/gim;
  for (const match of body.matchAll(linePattern)) {
    const seconds = dwellSeconds(match[3]);
    if (seconds === null) continue;
    pages.push({
      page_number: Number(match[1]),
      page_title: match[2].trim() || null,
      dwell_seconds: seconds,
    });
  }
  return pages.sort((a, b) => a.page_number - b.page_number);
}

function parsedDate(raw: string | null): string | null {
  if (!raw) return null;
  const normalized = raw
    .replace(/\bET\b/i, "-04:00")
    .replace(/\bEST\b/i, "-05:00")
    .replace(/\bEDT\b/i, "-04:00")
    .replace(/\bCT\b/i, "-05:00")
    .replace(/\bPT\b/i, "-07:00");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function parseDigideckAlert(body: string): ParsedDigideckSignal {
  if (!body.trim()) throw new DigideckParseError("DigiDeck alert body is empty");
  const recipient = parseRecipient(field(body, ["Recipient", "Viewer", "Contact"]));
  const separateEmail = field(body, ["Recipient Email", "Viewer Email", "Email"]);
  const recipientEmail = recipient.email ?? separateEmail?.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0].toLowerCase() ?? null;
  const deckName = field(body, ["Deck", "Presentation", "DigiDeck"]);
  const viewTime = parsedDate(field(body, ["Viewed At", "View Time", "Viewed", "View Date"]));
  const pages = parsePages(body);
  if (!recipient.name && !recipientEmail) throw new DigideckParseError("DigiDeck recipient is missing");
  if (!deckName) throw new DigideckParseError("DigiDeck deck name is missing");
  if (!viewTime) throw new DigideckParseError("DigiDeck view time is missing or invalid");
  if (!pages.length) throw new DigideckParseError("DigiDeck page dwell details are missing");

  const companyName = field(body, ["Company", "Organization", "Account"]);
  const deckVersion = field(body, ["Deck Version", "Presentation Version", "Version"]);
  const identity = [recipientEmail, recipient.name, companyName, deckName, deckVersion, viewTime]
    .map((value) => value?.trim().toLowerCase() ?? "")
    .join("|");
  return {
    external_id: `digideck:${createHash("sha256").update(identity).digest("hex").slice(0, 32)}`,
    source_category: "digideck",
    recipient_name: recipient.name,
    recipient_email: recipientEmail,
    company_name: companyName,
    deck_name: deckName,
    deck_version: deckVersion,
    viewed_at: viewTime,
    total_dwell_seconds: pages.reduce((sum, page) => sum + page.dwell_seconds, 0),
    page_dwell: pages,
    parser_version: DIGIDECK_PARSER_VERSION,
    raw_message_hash: createHash("sha256").update(body).digest("hex"),
  };
}

export interface DigideckAccountCandidate { id: string; canonical_name: string; domain: string | null }

function normalized(value: string | null): string {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function resolveDigideckAccount(
  companyName: string | null,
  recipientEmail: string | null,
  accounts: DigideckAccountCandidate[],
): DigideckAccountCandidate | null {
  const companyKey = normalized(companyName);
  const emailDomain = recipientEmail?.split("@")[1]?.toLowerCase() ?? "";
  const matches = accounts.filter((account) =>
    (companyKey && normalized(account.canonical_name) === companyKey)
    || (emailDomain && account.domain && (emailDomain === account.domain.toLowerCase() || emailDomain.endsWith(`.${account.domain.toLowerCase()}`)))
  );
  return matches.length === 1 ? matches[0] : null;
}

export async function ingestDigideckAlert(body: string): Promise<{ signal: ParsedDigideckSignal; account_id: string | null; inserted: boolean }> {
  const signal = parseDigideckAlert(body);
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const accountsResult = await supa.from("accounts").select("id, canonical_name, domain");
  if (accountsResult.error) throw new Error(`DigiDeck account resolver failed: ${accountsResult.error.message}`);
  const account = resolveDigideckAccount(signal.company_name, signal.recipient_email, accountsResult.data ?? []);
  const insert = await supa.from("engagement_signals").upsert({
    ...signal,
    account_id: account?.id ?? null,
  }, { onConflict: "external_id", ignoreDuplicates: true }).select("id");
  if (insert.error) throw new Error(`DigiDeck signal write failed: ${insert.error.message}`);
  return { signal, account_id: account?.id ?? null, inserted: Boolean(insert.data?.length) };
}
