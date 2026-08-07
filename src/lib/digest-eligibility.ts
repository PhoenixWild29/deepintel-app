export const DIGEST_RECOVERY_WINDOW_HOURS = 72;
export const SALES_PERSONAS = ["steve", "dave", "sarah", "ryan", "michael"] as const;

export interface DigestCandidate {
  id: string;
  headline: string;
  source_name?: string | null;
  published_at: string;
  reasoned_at?: string | null;
  persona_relevance?: readonly string[];
}

export interface RecoverySelectionOptions<T extends DigestCandidate> {
  candidates: readonly T[];
  windowStart: string;
  windowEnd: string;
  appearedItemIds: ReadonlySet<string>;
  appearedStoryKeys: ReadonlySet<string>;
  specializedItemIds: ReadonlySet<string>;
  currentWindowItemIds?: ReadonlySet<string>;
}

export function digestStoryKey(headline: string, sourceName?: string | null): string {
  const trimmedHeadline = headline.trim();
  const trimmedSource = sourceName?.trim() ?? "";
  const suffix = trimmedSource ? ` - ${trimmedSource}` : "";
  const withoutPublisher = suffix
    && trimmedHeadline.toLocaleLowerCase("en-US").endsWith(suffix.toLocaleLowerCase("en-US"))
    ? trimmedHeadline.slice(0, -suffix.length)
    : trimmedHeadline;

  return withoutPublisher
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isSalesPersonaQualified(personas: readonly string[] | undefined): boolean {
  return Boolean(personas?.some((persona) =>
    SALES_PERSONAS.includes(persona as typeof SALES_PERSONAS[number])
  ));
}

export function selectDigestRecoveryItems<T extends DigestCandidate>(
  options: RecoverySelectionOptions<T>,
): T[] {
  const windowStartMs = Date.parse(options.windowStart);
  const windowEndMs = Date.parse(options.windowEnd);
  const recoveryStartMs = windowEndMs - DIGEST_RECOVERY_WINDOW_HOURS * 60 * 60 * 1000;

  return options.candidates.filter((item) => {
    const publishedAtMs = Date.parse(item.published_at);
    const reasonedAtMs = item.reasoned_at ? Date.parse(item.reasoned_at) : Number.NaN;
    const storyKey = digestStoryKey(item.headline, item.source_name);

    return Number.isFinite(publishedAtMs)
      && Number.isFinite(reasonedAtMs)
      && publishedAtMs >= recoveryStartMs
      && publishedAtMs < windowStartMs
      && reasonedAtMs <= windowEndMs
      && isSalesPersonaQualified(item.persona_relevance)
      && !options.appearedItemIds.has(item.id)
      && !options.appearedStoryKeys.has(storyKey)
      && !options.specializedItemIds.has(item.id)
      && !options.currentWindowItemIds?.has(item.id);
  });
}

export function appendRecoveredItems<T extends { id: string }>(
  currentTopItems: readonly T[],
  recoveredItems: readonly T[],
): T[] {
  const seen = new Set(currentTopItems.map((item) => item.id));
  return [
    ...currentTopItems,
    ...recoveredItems.filter((item) => !seen.has(item.id)),
  ];
}

export function uniqueDigestItemIds(...groups: ReadonlyArray<readonly (string | null | undefined)[]>): string[] {
  return [...new Set(groups.flat().filter((id): id is string => Boolean(id)))];
}
