import { createHash } from "node:crypto";
import type { RawItem } from "@/types";
import {
  SOURCE_TIMEOUT_MS,
  SOURCE_UA,
  classifySportsBusinessItem,
  dedupeItems,
  isTimeoutError,
} from "./sports-source-utils";

export const SPONSORSHIP_KEYWORDS = /\b(?:sponsor(?:ship|ed|s)?|partner(?:ship|ed|s)?|naming rights|official|activation|renewal|renews?|deal)\b/i;

export interface HtmlIndexSourceConfig {
  source: string;
  sourceName: string;
  indexUrl: string;
  pathPattern: RegExp;
  cap: number;
  priorityCategory: RawItem["source_category"];
  tags: string[];
  sponsorshipGate?: boolean;
  headlineFromContext?: (anchorText: string, contextHtml: string) => string;
}

type RobotsRule = { allow: boolean; pattern: string };
type RobotsGroup = { agents: string[]; rules: RobotsRule[]; crawlDelayMs: number };
type RobotsDecision = { allowed: boolean; crawlDelayMs: number };

const robotsCache = new Map<string, { expiresAt: number; groups: RobotsGroup[] | null; denied: boolean }>();
const lastOriginRequest = new Map<string, number>();

function stripHtml(value: string, max = 800): string {
  return value
    .replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&nbsp;/gi, " ")
    .replace(/&#x?[0-9a-f]+;/gi, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function canonicalUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    url.search = "";
    return url.toString().replace(/\/$/, "");
  } catch {
    return value.replace(/[?#].*$/, "").replace(/\/$/, "");
  }
}

function externalId(source: string, url: string): string {
  return `${source}:${createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 24)}`;
}

function dateFrom(value: string, fallbackMs: number): string {
  const numeric = value.match(/\/(20\d{2})\/(\d{1,2})\/(\d{1,2})(?:\/|$)/);
  if (numeric) return new Date(Date.UTC(+numeric[1], +numeric[2] - 1, +numeric[3])).toISOString();

  const named = value.match(/\/(20\d{2})\/(january|february|march|april|may|june|july|august|september|october|november|december)\/(\d{1,2})(?:\/|$)/i);
  if (named) return new Date(`${named[2]} ${named[3]}, ${named[1]} 12:00:00 UTC`).toISOString();

  const iso = value.match(/\b(20\d{2}-\d{2}-\d{2})(?:[T\s][0-9:.+-Z]+)?\b/);
  if (iso) {
    const parsed = new Date(iso[0]);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }
  const namedDate = value.match(/\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+20\d{2}\b/i);
  if (namedDate) return new Date(`${namedDate[0]} 12:00:00 UTC`).toISOString();
  return new Date(fallbackMs).toISOString();
}

function parseRobots(text: string): RobotsGroup[] {
  const groups: RobotsGroup[] = [];
  let current: RobotsGroup | null = null;
  let sawDirective = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    if (!line) continue;
    const match = line.match(/^([^:]+):\s*(.*)$/);
    if (!match) continue;
    const key = match[1].trim().toLowerCase();
    const value = match[2].trim();
    if (key === "user-agent") {
      if (!current || sawDirective) {
        current = { agents: [], rules: [], crawlDelayMs: 0 };
        groups.push(current);
        sawDirective = false;
      }
      current.agents.push(value.toLowerCase());
      continue;
    }
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      if (value) current.rules.push({ allow: key === "allow", pattern: value });
      sawDirective = true;
    } else if (key === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) current.crawlDelayMs = Math.ceil(seconds * 1000);
      sawDirective = true;
    }
  }
  return groups;
}

function ruleMatches(path: string, pattern: string): boolean {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .replace(/[.+?^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`).test(path);
}

export function evaluateRobots(text: string, targetUrl: string): RobotsDecision {
  const groups = parseRobots(text);
  const exact = groups.filter((group) => group.agents.some((agent) => "deepintel".includes(agent) && agent !== "*"));
  const selected = exact.length ? exact : groups.filter((group) => group.agents.includes("*"));
  const path = `${new URL(targetUrl).pathname}${new URL(targetUrl).search}`;
  const rules = selected.flatMap((group) => group.rules).filter((rule) => ruleMatches(path, rule.pattern));
  rules.sort((a, b) => b.pattern.length - a.pattern.length || Number(b.allow) - Number(a.allow));
  return {
    allowed: rules[0]?.allow ?? true,
    crawlDelayMs: Math.max(0, ...selected.map((group) => group.crawlDelayMs)),
  };
}

async function robotsDecision(targetUrl: string, source: string): Promise<RobotsDecision> {
  const target = new URL(targetUrl);
  const origin = target.origin;
  const cached = robotsCache.get(origin);
  if (cached && cached.expiresAt > Date.now()) {
    if (cached.denied) return { allowed: false, crawlDelayMs: 0 };
    return cached.groups ? evaluateRobotsGroups(cached.groups, targetUrl) : { allowed: true, crawlDelayMs: 0 };
  }

  let response: Response;
  try {
    response = await fetch(`${origin}/robots.txt`, {
      headers: { "User-Agent": SOURCE_UA },
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    });
    lastOriginRequest.set(origin, Date.now());
  } catch (error: unknown) {
    console.warn(`[${source}] robots.txt unavailable; crawl denied:`, error instanceof Error ? error.message : String(error));
    return { allowed: false, crawlDelayMs: 0 };
  }

  if (response.status === 401 || response.status === 403 || response.status === 429 || response.status >= 500) {
    robotsCache.set(origin, { expiresAt: Date.now() + 60 * 60 * 1000, groups: null, denied: true });
    return { allowed: false, crawlDelayMs: 0 };
  }
  if (!response.ok) {
    robotsCache.set(origin, { expiresAt: Date.now() + 6 * 60 * 60 * 1000, groups: null, denied: false });
    return { allowed: true, crawlDelayMs: 0 };
  }
  const groups = parseRobots(await response.text());
  robotsCache.set(origin, { expiresAt: Date.now() + 6 * 60 * 60 * 1000, groups, denied: false });
  return evaluateRobotsGroups(groups, targetUrl);
}

function evaluateRobotsGroups(groups: RobotsGroup[], targetUrl: string): RobotsDecision {
  const serialized = groups.flatMap((group) => [
    ...group.agents.map((agent) => `User-agent: ${agent}`),
    ...group.rules.map((rule) => `${rule.allow ? "Allow" : "Disallow"}: ${rule.pattern}`),
    ...(group.crawlDelayMs ? [`Crawl-delay: ${group.crawlDelayMs / 1000}`] : []),
    "",
  ]).join("\n");
  return evaluateRobots(serialized, targetUrl);
}

async function waitForOrigin(origin: string, delayMs: number): Promise<void> {
  const remaining = delayMs - (Date.now() - (lastOriginRequest.get(origin) ?? 0));
  if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
}

export async function fetchHtmlRespectingRobots(url: string, source: string): Promise<string | null> {
  const decision = await robotsDecision(url, source);
  if (!decision.allowed) {
    console.warn(`[${source}] robots policy denies ${new URL(url).pathname}`);
    return null;
  }
  const origin = new URL(url).origin;
  await waitForOrigin(origin, decision.crawlDelayMs);
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": SOURCE_UA, Accept: "text/html,application/xhtml+xml" },
      signal: AbortSignal.timeout(SOURCE_TIMEOUT_MS),
    });
    lastOriginRequest.set(origin, Date.now());
    if (!response.ok) {
      console.warn(`[${source}] ${url}: HTTP ${response.status}`);
      return null;
    }
    return response.text();
  } catch (error: unknown) {
    if (isTimeoutError(error)) {
      console.warn(`[${source}] ${url}: timeout after ${SOURCE_TIMEOUT_MS}ms`);
      return null;
    }
    throw error;
  }
}

export function createHtmlIndexSource(config: HtmlIndexSourceConfig) {
  const parse = (html: string, fetchedAtMs = Date.now()): RawItem[] => {
    const items: RawItem[] = [];
    const anchorPattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    for (const match of html.matchAll(anchorPattern)) {
      let url: URL;
      try {
        url = new URL(match[1], config.indexUrl);
      } catch {
        continue;
      }
      if (url.origin !== new URL(config.indexUrl).origin || !config.pathPattern.test(url.pathname)) continue;
      config.pathPattern.lastIndex = 0;
      const start = Math.max(0, (match.index ?? 0) - 500);
      const contextHtml = html.slice(start, (match.index ?? 0) + match[0].length + 500);
      const anchorText = stripHtml(match[2], 500);
      const headline = stripHtml(config.headlineFromContext?.(anchorText, contextHtml) ?? anchorText, 500);
      if (!headline || /^(?:news|read more|view all|more)$/i.test(headline)) continue;
      const summary = stripHtml(contextHtml, 800);
      if (config.sponsorshipGate && !SPONSORSHIP_KEYWORDS.test(`${headline} ${summary}`)) continue;
      const classification = classifySportsBusinessItem(headline, summary);
      items.push({
        external_id: externalId(config.source, url.toString()),
        source: config.source,
        source_category: classification.category === "news" ? config.priorityCategory : classification.category,
        source_name: config.sourceName,
        url: canonicalUrl(url.toString()),
        headline,
        raw_summary: summary || `${config.sourceName} index item`,
        published_at: dateFrom(`${url.pathname} ${contextHtml}`, fetchedAtMs),
        tags: [...new Set([...config.tags, ...classification.tags])].slice(0, 8),
      });
    }
    return dedupeItems(items).slice(0, config.cap);
  };

  const fetchSource = async (): Promise<RawItem[]> => {
    try {
      const html = await fetchHtmlRespectingRobots(config.indexUrl, config.source);
      return html ? parse(html) : [];
    } catch (error: unknown) {
      console.warn(`[${config.source}] error:`, error instanceof Error ? error.message : String(error));
      return [];
    }
  };

  return { config, parse, fetch: fetchSource };
}

export const htmlSourceTestHooks = { stripHtml, parseRobots };
