// Strategy.md content for the Revenue Engine pane.
//
// SD-1: this module migrated from "static Plan extract" to "DB-backed
// strategy_versions WHERE status='approved' with Plan-extract fallback."
// Behavior change is zero post-migration because the seed row carries
// today's getStrategyMarkdown() output byte-for-byte.
//
// Read order (Codex SD-1 tightener #2):
//   1. Try strategy_versions WHERE status='approved' (single row by
//      design — the migration's unique partial index enforces it).
//   2. On DB error (table missing, network blip, RLS misconfigured,
//      etc.) OR on no-approved-row, fall back to the Plan extract.
//      Both branches log a warning so Vercel logs surface the path
//      that served the request.
//
// Per Strategic_Revenue_Engine_Prototype_Spec.md §2.2 the Strategy.md
// pane displays content drawn ONLY from
// Strategic_Revenue_Engine_Plan.md, specifically these five sections:
//
//   §2.1 Why this is the most important app SportsBiz can build right now
//   §2.2 Why it should be standalone, not a feature in DeepIntel
//   §2.3 Two sides, one engine
//   §6.2 The two ICPs
//   §6.5 Compliance and privacy boundary
//
// "Do not paraphrase or rewrite; display what the source doc says."
//
// IMPLEMENTATION NOTE: the Plan extractor depends on stable section
// numbers in the Plan file. If §2.x or §6.x is renumbered,
// REQUIRED_SECTIONS below must be updated. extractSections fails
// loudly if any required section is missing — getStrategyMarkdown()
// converts that into a route-level 500 only when the DB read also
// fails AND the Plan fallback can't satisfy the request.

import { promises as fs } from "node:fs";
import path from "node:path";

import { getServiceClient } from "./supabase";

export const REQUIRED_SECTIONS = ["2.1", "2.2", "2.3", "6.2", "6.5"] as const;
export type SectionId = (typeof REQUIRED_SECTIONS)[number];

const PLAN_PATH = path.join(
  process.cwd(),
  "Strategic_Revenue_Engine",
  "Strategic_Revenue_Engine_Plan.md"
);

/**
 * Read the Plan file from disk. Vercel output-file-tracing is
 * configured in next.config.ts so this file is bundled with the
 * /api/revenue-engine/strategy route.
 */
async function readPlan(): Promise<string> {
  return fs.readFile(PLAN_PATH, "utf8");
}

interface Heading {
  /** Markdown heading depth (number of `#`). */
  level: number;
  /** Section number prefix (e.g. "2.1", "6.5"), or null if unmatched. */
  number: string | null;
  /** Zero-based line index in the source. */
  line: number;
}

const HEADING_RE = /^(#{1,6})\s+(\d+(?:\.\d+)?)\s+/;

function parseHeadings(lines: string[]): Heading[] {
  const out: Heading[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(HEADING_RE);
    if (!m) continue;
    out.push({ level: m[1].length, number: m[2], line: i });
  }
  return out;
}

/**
 * Slice each requested section from the Plan. A section runs from its
 * heading line through the line before the next heading at the same
 * or shallower level. Returns sections in REQUIRED_SECTIONS order.
 *
 * Throws if any required section is not found in the source.
 */
export function extractSections(planMarkdown: string, want: readonly string[] = REQUIRED_SECTIONS): string[] {
  const lines = planMarkdown.split(/\r?\n/);
  const headings = parseHeadings(lines);
  const out: string[] = [];

  for (const wantedNum of want) {
    const startIdx = headings.findIndex((h) => h.number === wantedNum);
    if (startIdx === -1) {
      throw new Error(`Strategy.md required section §${wantedNum} not found in Plan file`);
    }
    const start = headings[startIdx];
    // Section ends at the next heading whose level is <= start.level.
    let endLine = lines.length;
    for (let j = startIdx + 1; j < headings.length; j++) {
      if (headings[j].level <= start.level) {
        endLine = headings[j].line;
        break;
      }
    }
    // Trim trailing blank lines so the joined output doesn't accumulate gaps.
    while (endLine > start.line + 1 && lines[endLine - 1].trim() === "") endLine--;
    out.push(lines.slice(start.line, endLine).join("\n"));
  }

  return out;
}

/**
 * SD-1 DB-first reader. Returns the rendered_markdown of the
 * currently-approved strategy_versions row, or null when there isn't
 * one. Any DB error throws — the caller catches and falls back so a
 * transient outage on the strategy_versions table can't take Strategy
 * (and therefore Implementation, Outreach, Oversight, Regenerate)
 * offline. Codex SD-1 tightener #2 — the missing-table case at
 * deploy time before the migration runs is a real scenario this has
 * to survive.
 */
async function readApprovedFromDb(): Promise<string | null> {
  const supa = getServiceClient();
  const { data, error } = await supa
    .from("strategy_versions")
    .select("rendered_markdown")
    .eq("status", "approved")
    // Deterministic ordering even though the unique partial index
    // guarantees at most one approved row.
    .order("approved_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`strategy_versions read failed: ${error.message}`);
  }
  if (!data) return null;
  const md = (data as { rendered_markdown: string | null }).rendered_markdown;
  return typeof md === "string" && md.length > 0 ? md : null;
}

/**
 * The original Plan-extract reader, retained as the fallback path.
 */
async function readPlanExtract(): Promise<string> {
  const plan = await readPlan();
  const sections = extractSections(plan);
  const intro =
    "## What SportsBiz can offer (from the Plan)\n\n*Read-only. Drawn verbatim from `Strategic_Revenue_Engine_Plan.md`. The Outreach generator (RE-3) grounds every claim against this content.*\n";
  return [intro, ...sections].join("\n\n");
}

/**
 * Public entry point. Returns the Strategy.md markdown ready to render.
 *
 * Try the DB-backed approved version first. Fall back to the Plan
 * extract on (a) clean null result, OR (b) any DB error including
 * missing-table during deploy/migration windows.
 *
 * Throws only when BOTH paths fail (DB error AND Plan extract throws).
 */
export async function getStrategyMarkdown(): Promise<string> {
  try {
    const approved = await readApprovedFromDb();
    if (approved) {
      console.log("[strategy-md] served approved strategy_versions row");
      return approved;
    }
    console.warn(
      "[strategy-md] no approved strategy_versions row, falling back to Plan extract"
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(
      `[strategy-md] DB strategy read failed, falling back to Plan extract: ${msg}`
    );
  }
  return readPlanExtract();
}
