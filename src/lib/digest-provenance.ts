import { normalizeHotLeadSourceUrl } from "@/lib/hot-leads";

export const PROVENANCE_ORIGINS = [
  "public_published",
  "internal_or_seeded",
  "unknown",
] as const;

export type ProvenanceOrigin = typeof PROVENANCE_ORIGINS[number];
export type KnownOrUnknown = string | "unknown";

export interface ItemProvenance {
  provenance_origin: ProvenanceOrigin;
  canonical_public_url: KnownOrUnknown;
  publisher_or_issuing_body: KnownOrUnknown;
  demo_seeded_not_publicly_attributable: boolean;
}

export interface DigestItemProvenance extends ItemProvenance {
  rendered_item: string;
}

export type DigestItemProvenanceBySection = Record<string, DigestItemProvenance[]>;

const NON_PUBLISHER_LABELS = [
  /^unknown source$/i,
  /^google news$/i,
  /^deepintel\b/i,
];

export function normalizeCarriedPublicUrl(value: unknown): KnownOrUnknown {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) return "unknown";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return "unknown";
    return normalizeHotLeadSourceUrl(parsed.toString());
  } catch {
    return "unknown";
  }
}

export function publisherOrUnknown(value: unknown): KnownOrUnknown {
  const publisher = typeof value === "string" ? value.trim() : "";
  if (!publisher || NON_PUBLISHER_LABELS.some((pattern) => pattern.test(publisher))) return "unknown";
  return publisher;
}

export function publicPublishedProvenance(
  url: unknown,
  publisher: unknown,
): ItemProvenance {
  const canonicalPublicUrl = normalizeCarriedPublicUrl(url);
  return {
    provenance_origin: canonicalPublicUrl === "unknown" ? "unknown" : "public_published",
    canonical_public_url: canonicalPublicUrl,
    publisher_or_issuing_body: publisherOrUnknown(publisher),
    demo_seeded_not_publicly_attributable: false,
  };
}

export function internalOrSeededProvenance(options: {
  url?: unknown;
  publisher?: unknown;
  demoSeededDealOps?: boolean;
} = {}): ItemProvenance {
  return {
    provenance_origin: "internal_or_seeded",
    canonical_public_url: normalizeCarriedPublicUrl(options.url),
    publisher_or_issuing_body: publisherOrUnknown(options.publisher),
    demo_seeded_not_publicly_attributable: options.demoSeededDealOps === true,
  };
}

export function unknownProvenance(): ItemProvenance {
  return {
    provenance_origin: "unknown",
    canonical_public_url: "unknown",
    publisher_or_issuing_body: "unknown",
    demo_seeded_not_publicly_attributable: false,
  };
}

export function filingPublisher(signalType: unknown, organization: unknown, sourceName: unknown): KnownOrUnknown {
  return signalType === "filing_mention"
    ? publisherOrUnknown(organization)
    : publisherOrUnknown(sourceName);
}

export function buySignalProvenance(row: Record<string, unknown>): ItemProvenance {
  return publicPublishedProvenance(
    row.source_url,
    filingPublisher(row.signal_type, row.organization, row.source_name),
  );
}

export function withRenderedItem(renderedItem: string, provenance: ItemProvenance): DigestItemProvenance {
  return { rendered_item: renderedItem, ...provenance };
}
