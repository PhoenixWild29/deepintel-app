import { createHash } from "node:crypto";
import type { RawItem } from "@/types";
import {
  classifySportsBusinessItem,
  cleanText,
  dedupeItems,
  delay,
} from "./sports-source-utils";
import { fetchHtmlRespectingRobots } from "./html-index-source";

const SITEMAP_URL = "https://newsletter.sportstechx.com/sitemap.xml";
const NEWSLETTER_ORIGIN = "https://newsletter.sportstechx.com";

interface SitemapEntry {
  url: string;
  lastModified: string;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#(?:x27|39);/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(Number.parseInt(code, 16)));
}

function canonicalUrl(value: string): string {
  const url = new URL(value);
  url.hash = "";
  url.search = "";
  return url.toString().replace(/\/$/, "");
}

function externalId(url: string): string {
  return `sportstechx:${createHash("sha256").update(canonicalUrl(url)).digest("hex").slice(0, 24)}`;
}

function xmlValue(block: string, element: string): string {
  const match = block.match(new RegExp(`<${element}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${element}>`, "i"));
  return decodeEntities(match?.[1]?.trim() ?? "");
}

export function parseSportsTechXSitemap(xml: string): SitemapEntry[] {
  const entries: SitemapEntry[] = [];
  for (const match of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)) {
    const rawUrl = xmlValue(match[1], "loc");
    const rawDate = xmlValue(match[1], "lastmod");
    try {
      const url = new URL(rawUrl);
      if (url.origin !== NEWSLETTER_ORIGIN || !url.pathname.startsWith("/p/")) continue;
      const date = new Date(rawDate);
      if (Number.isNaN(date.getTime())) continue;
      entries.push({ url: canonicalUrl(url.toString()), lastModified: date.toISOString() });
    } catch {
      continue;
    }
  }
  return entries.sort((a, b) => Date.parse(b.lastModified) - Date.parse(a.lastModified));
}

function attribute(tag: string, name: string): string {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, "i"));
  return decodeEntities(match?.[2] ?? "");
}

function metadata(html: string): { title: string; description: string } {
  let title = "";
  let description = "";
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attribute(match[0], "property") || attribute(match[0], "name")).toLowerCase();
    const content = attribute(match[0], "content");
    if (!title && key === "og:title") title = content;
    if (!description && (key === "og:description" || key === "description")) description = content;
  }
  if (!title) title = decodeEntities(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  return { title: cleanText(title, 500), description: cleanText(description) };
}

function headlineFromSlug(url: string): string {
  const slug = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "SportsTechX newsletter update";
  return slug
    .replace(/^utm-source-rss-utm-medium-rss-utm-campaign-/, "")
    .replace(/-/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function parseSportsTechX(
  sitemapXml: string,
  pages: Readonly<Record<string, string>> = {},
): RawItem[] {
  const items = parseSportsTechXSitemap(sitemapXml).map((entry) => {
    const page = metadata(pages[entry.url] ?? "");
    const headline = page.title || headlineFromSlug(entry.url);
    const summary = page.description || `SportsTechX public newsletter entry: ${headline}`;
    const classification = classifySportsBusinessItem(headline, summary);
    return {
      external_id: externalId(entry.url),
      source: "sportstechx",
      source_category: classification.category === "news" ? "investment" as const : classification.category,
      source_name: "SportsTechX",
      url: entry.url,
      headline,
      raw_summary: summary,
      published_at: entry.lastModified,
      tags: [...new Set(["sportstechx", "sports-tech", ...classification.tags])].slice(0, 8),
    };
  });
  return dedupeItems(items).slice(0, sportstechxSource.config.cap);
}

async function fetchSportsTechXSource(): Promise<RawItem[]> {
  try {
    const sitemap = await fetchHtmlRespectingRobots(SITEMAP_URL, "sportstechx");
    if (!sitemap) return [];

    const pages: Record<string, string> = {};
    const candidates = parseSportsTechXSitemap(sitemap).slice(0, sportstechxSource.config.cap + 2);
    for (const [index, entry] of candidates.entries()) {
      const html = await fetchHtmlRespectingRobots(entry.url, "sportstechx");
      if (html) pages[entry.url] = html;
      if (index < candidates.length - 1) await delay();
    }
    return parseSportsTechX(sitemap, pages);
  } catch (error: unknown) {
    console.warn("[sportstechx] error:", error instanceof Error ? error.message : String(error));
    return [];
  }
}

export const sportstechxSource = {
  config: {
    source: "sportstechx",
    sourceName: "SportsTechX",
    sitemapUrl: SITEMAP_URL,
    cap: 3,
  },
  parse: parseSportsTechX,
  fetch: fetchSportsTechXSource,
};

export const fetchSportsTechX = sportstechxSource.fetch;
