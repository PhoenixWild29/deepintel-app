export const DOSSIER_MAX_CHARACTERS = 10_000;

export type DossierAccount = {
  name: string;
  domain?: string | null;
  isAnchor?: boolean;
  deals: Array<{ name: string; status: string; renewalDate?: string | null; notes?: string | null }>;
  people: Array<{
    name: string;
    title?: string | null;
    sourceLabel?: string | null;
    sourceUrl?: string | null;
    reviewDate?: string | null;
    profileStatus?: string | null;
  }>;
  propertyIntel?: Array<{
    brand: string;
    property: string;
    designation: string;
    status: string;
    sourceBacked: boolean;
    sourceDate?: string | null;
  }>;
};

function provenance(notes?: string | null): string {
  return notes?.toLowerCase().includes("demo seed") ? "demo-seeded" : "DeepIntel Deal Ops";
}

export function renderAccountDossier(accounts: DossierAccount[], generatedDate: string): string {
  const rows = [
    "# DeepIntel Account Dossier",
    "",
    `Generated ${generatedDate}. Review-then-execute: this file is reference material and performs no external write.`,
    "",
    "## Provenance rules",
    "",
    "- Demo-seeded values are labeled `demo-seeded` and must not be represented as verified CRM facts.",
    "- People entries include their public source and last review date; missing evidence is labeled `unverified`.",
    "- Deal and property intelligence must retain its DeepIntel source label and date when quoted downstream.",
    "",
  ];

  for (const account of accounts) {
    const block = [`## ${account.name}${account.isAnchor ? " (anchor)" : ""}`, ""];
    block.push(`- Account — Source: DeepIntel account graph; Date: ${generatedDate}${account.domain ? `; Domain: ${account.domain}` : ""}`);
    block.push("", "### Deal book", "");
    if (!account.deals.length) block.push(`- No current deal record — Source: DeepIntel Deal Ops; Date: ${generatedDate}`);
    for (const deal of account.deals) {
      block.push(`- ${deal.name} (${deal.status})${deal.renewalDate ? `, renewal ${deal.renewalDate}` : ""} [${provenance(deal.notes)}] — Source: ${provenance(deal.notes)}; Date: ${deal.renewalDate || generatedDate}`);
    }
    block.push("", "### Verified decision-makers", "");
    if (!account.people.length) block.push(`- No reviewed person record — Source: DeepIntel People Admin; Date: ${generatedDate}`);
    for (const person of account.people) {
      const source = person.sourceLabel || "unverified";
      const reviewDate = person.reviewDate?.slice(0, 10) || generatedDate;
      const status = person.profileStatus === "canonical" ? "reviewed" : "unverified";
      block.push(`- ${person.name}${person.title ? ` — ${person.title}` : ""} [${status}] — Source: ${source}${person.sourceUrl ? ` (${person.sourceUrl})` : ""}; Review date: ${reviewDate}`);
    }
    block.push("", "### Property intelligence", "");
    if (!account.propertyIntel?.length) block.push(`- No linked property intelligence — Source: DeepIntel entity graph; Date: ${generatedDate}`);
    for (const entry of account.propertyIntel ?? []) {
      block.push(`- ${entry.brand} is ${entry.designation} at ${entry.property} (${entry.status}) [${entry.sourceBacked ? "source-backed" : "unverified"}] — Source: DeepIntel entity graph; Date: ${entry.sourceDate?.slice(0, 10) || generatedDate}`);
    }
    block.push("");

    const candidate = [...rows, ...block].join("\n");
    if (candidate.length > DOSSIER_MAX_CHARACTERS - 140) {
      rows.push(`- Additional accounts omitted to preserve the 10k-character connector limit — Source: DeepIntel export guard; Date: ${generatedDate}`, "");
      break;
    }
    rows.push(...block);
  }

  return `${rows.join("\n").trim()}\n`;
}

export async function generateAccountDossier(now = new Date()): Promise<{ fileName: string; markdown: string }> {
  const { getServiceClient } = await import("@/lib/supabase");
  const supa = getServiceClient();
  const [result, brandResult] = await Promise.all([
    supa
      .from("accounts")
      .select("id, canonical_name, domain, is_anchor, deals(deal_name, status, renewal_target_date, notes), account_people(full_name, current_title, title, primary_source_label, primary_source_url, primary_source_accessed_at, last_verified_at, profile_status, is_deleted)")
      .order("is_anchor", { ascending: false })
      .order("canonical_name", { ascending: true }),
    supa
      .from("brands")
      .select("account_id, canonical_name, sponsorships(designation, status, source_item_ids, updated_at, properties(canonical_name))")
      .eq("is_deleted", false)
      .not("account_id", "is", null),
  ]);
  if (result.error) throw new Error(`Dossier query failed: ${result.error.message}`);
  if (brandResult.error) throw new Error(`Dossier property query failed: ${brandResult.error.message}`);

  const propertyByAccount = new Map<string, NonNullable<DossierAccount["propertyIntel"]>>();
  for (const brand of (brandResult.data ?? []) as Record<string, unknown>[]) {
    const accountId = String(brand.account_id);
    const target = propertyByAccount.get(accountId) ?? [];
    for (const sponsorship of (brand.sponsorships ?? []) as Record<string, unknown>[]) {
      const property = Array.isArray(sponsorship.properties) ? sponsorship.properties[0] : sponsorship.properties;
      const propertyName = property && typeof property === "object"
        ? String((property as Record<string, unknown>).canonical_name)
        : "Unknown property";
      target.push({
        brand: String(brand.canonical_name),
        property: propertyName,
        designation: String(sponsorship.designation).replaceAll("_", " "),
        status: String(sponsorship.status),
        sourceBacked: Array.isArray(sponsorship.source_item_ids) && sponsorship.source_item_ids.length > 0,
        sourceDate: sponsorship.updated_at as string | null,
      });
    }
    propertyByAccount.set(accountId, target);
  }

  const accounts: DossierAccount[] = ((result.data ?? []) as Record<string, unknown>[]).map((row) => ({
    name: String(row.canonical_name),
    domain: row.domain as string | null,
    isAnchor: Boolean(row.is_anchor),
    deals: ((row.deals ?? []) as Record<string, unknown>[]).map((deal) => ({
      name: String(deal.deal_name),
      status: String(deal.status),
      renewalDate: deal.renewal_target_date as string | null,
      notes: deal.notes as string | null,
    })),
    people: ((row.account_people ?? []) as Record<string, unknown>[])
      .filter((person) =>
        person.is_deleted !== true
        && person.profile_status === "canonical"
        && Boolean(person.primary_source_label)
        && Boolean(person.last_verified_at || person.primary_source_accessed_at)
      )
      .map((person) => ({
        name: String(person.full_name),
        title: (person.current_title || person.title) as string | null,
        sourceLabel: person.primary_source_label as string | null,
        sourceUrl: person.primary_source_url as string | null,
        reviewDate: (person.last_verified_at || person.primary_source_accessed_at) as string | null,
        profileStatus: person.profile_status as string | null,
      })),
    propertyIntel: propertyByAccount.get(String(row.id)) ?? [],
  }));
  const date = now.toISOString().slice(0, 10);
  return { fileName: `deepintel-account-dossier-${date}.md`, markdown: renderAccountDossier(accounts, date) };
}
