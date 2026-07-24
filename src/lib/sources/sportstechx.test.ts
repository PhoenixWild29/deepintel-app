import { describe, expect, it } from "vitest";
import { parseSportsTechX, parseSportsTechXSitemap, sportstechxSource } from "./sportstechx";

function sitemap(entries: Array<{ path: string; date: string }>): string {
  return `<?xml version="1.0"?><urlset>${entries.map((entry) => `
    <url>
      <loc>https://newsletter.sportstechx.com${entry.path}</loc>
      <lastmod>${entry.date}</lastmod>
    </url>`).join("")}</urlset>`;
}

describe("SportsTechX public newsletter source", () => {
  it("keeps only public newsletter entries and sorts newest first", () => {
    const parsed = parseSportsTechXSitemap(sitemap([
      { path: "/p/older-story", date: "2026-07-10" },
      { path: "/subscribe", date: "2026-07-30" },
      { path: "/p/newer-story", date: "2026-07-24" },
    ]));

    expect(parsed.map((entry) => entry.url)).toEqual([
      "https://newsletter.sportstechx.com/p/newer-story",
      "https://newsletter.sportstechx.com/p/older-story",
    ]);
  });

  it("uses public page metadata and classifies investment signals", () => {
    const url = "https://newsletter.sportstechx.com/p/190-introducing-playmakers";
    const xml = sitemap([{ path: "/p/190-introducing-playmakers", date: "2026-07-24" }]);
    const [item] = parseSportsTechX(xml, {
      [url]: `<html><head>
        <meta name="description" content="Twenty-four founders have raised $250M in venture capital">
        <meta property="og:title" content="#190 Introducing Playmakers &amp; investors">
      </head></html>`,
    });

    expect(item).toMatchObject({
      source: "sportstechx",
      source_name: "SportsTechX",
      source_category: "investment",
      url,
      headline: "#190 Introducing Playmakers & investors",
      raw_summary: "Twenty-four founders have raised $250M in venture capital",
      published_at: "2026-07-24T00:00:00.000Z",
    });
    expect(item.external_id).toMatch(/^sportstechx:/);
    expect(item.tags).toContain("sports-tech");
  });

  it("deduplicates entries and enforces the per-source cap", () => {
    const entries = Array.from({ length: sportstechxSource.config.cap + 2 }, (_, index) => ({
      path: `/p/story-${index}`,
      date: `2026-07-${String(20 - index).padStart(2, "0")}`,
    }));
    entries.push(entries[0]);

    const parsed = parseSportsTechX(sitemap(entries));

    expect(parsed).toHaveLength(sportstechxSource.config.cap);
    expect(new Set(parsed.map((item) => item.external_id)).size).toBe(parsed.length);
  });
});
