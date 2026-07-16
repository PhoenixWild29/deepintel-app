export const FOCUS_AREA_KEYS = [
  "charlotte-market",
  "college-athletics",
  "golf-premium",
] as const;

export type FocusAreaKey = (typeof FOCUS_AREA_KEYS)[number];

export const FOCUS_AREA_TAG_PREFIX = "focus-area:";
