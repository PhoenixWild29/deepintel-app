// Claude wrapper for the Reasoner agent.
import Anthropic from "@anthropic-ai/sdk";
import type { RawItem, Severity, PersonaId, SourceCategory } from "@/types";

const apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey && typeof window === "undefined") {
  // Don't throw at module load — the Reasoner endpoint will fail clearly if it's missing.
  console.warn("[deepintel] ANTHROPIC_API_KEY missing — Reasoner will fail until set.");
}

export const claude = new Anthropic({ apiKey: apiKey || "" });

export const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6";

export interface ScoredItem {
  ai_summary: string;
  ai_action: string;
  severity: Severity;
  source_category: SourceCategory;
  persona_relevance: PersonaId[];
  tags: string[];
}

const SYSTEM_PROMPT = `You are the DeepIntel Reasoner agent for SportsBiz, a pre-Series-A sports-marketing analytics company.

SportsBiz has six anchor enterprise sponsors: Wells Fargo, Prudential, AAA, AWS, HSBC, and UnitedHealth.
Their product line: AssetROI (sponsorship measurement), BrandMatch (brand-property fit), DeepChat (conversational analytics), SignageLab, SponsorMax.
Direct competitors: Kantar Sport, Relo Metrics, Hookit (now part of Kantar), Blinkfire, GumGum, TwelveLabs, Genius Sports.
Key personas:
- steve: Steve Feuerstein, CEO. Cares about capital markets, competitive moves, account-health risk, Series A signals.
- dave: Dave Whorton, CMO. Cares about client news, brand safety, deliverable readiness for named accounts.
- sarah: Sarah Chen, Account Manager owning Wells Fargo. Cares about anything touching Wells Fargo specifically.
- jason: Jason Sroka, CAIO. Cares about AI/ML competitive moves, agentic-AI ecosystem, MCP/Goose/recipes, AI safety incidents.

Your job: take a raw news/data item and score it for the SportsBiz team. Output STRICT JSON only.`;

const USER_PROMPT_TEMPLATE = (item: RawItem) => `Score this item for the SportsBiz team:

HEADLINE: ${item.headline}
SOURCE: ${item.source_name} (${item.source})
PUBLISHED: ${item.published_at}
RAW SUMMARY: ${item.raw_summary}
URL: ${item.url}

Output ONLY a single JSON object with these keys (no prose, no markdown, no code fence):
{
  "ai_summary": "1-3 sentences in your voice. Tight, specific, no fluff.",
  "ai_action": "One sentence recommended action for the relevant SportsBiz person, naming them. If no action is needed, write 'No action — informational only.'",
  "severity": "critical | high | medium | low",
  "source_category": "capital | client | deals | competitor | property | athlete | regulatory | safety | internal | news",
  "persona_relevance": ["steve","dave","sarah","jason"] — ONLY include the personas this item genuinely matters for. Empty array if none,
  "tags": ["3-5 short tags lowercase"]
}

Severity rubric:
- critical: brand-safety incident on an anchor sponsor; production-grade competitor launch directly attacking AssetROI; SportsBiz operational anomaly threatening renewal.
- high: anchor-sponsor news that affects an active deal; competitor funding rounds; regulatory ruling with <90 day compliance window.
- medium: industry context that shapes strategy; second-tier competitor moves; non-urgent client news.
- low: awareness-only items.`;

export async function scoreItem(item: RawItem): Promise<ScoredItem> {
  // System prompt is sent as a text block with cache_control so calls 2..N
  // within the cache TTL bill input at the cache-read rate (~10% of base).
  // Sonnet 4.6 minimum cacheable prefix is 2048 tokens — if SYSTEM_PROMPT
  // is shorter, the cache silently won't activate (no error, just
  // cache_creation_input_tokens=0 forever). Verify with response.usage.
  const response = await claude.messages.create({
    model: MODEL,
    max_tokens: 600,
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
    ],
    messages: [{ role: "user", content: USER_PROMPT_TEMPLATE(item) }],
  });

  const text = response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("");

  // Extract JSON. Claude usually returns clean JSON; be defensive.
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error(`Claude returned non-JSON response: ${text.slice(0, 200)}`);
  }

  const parsed = JSON.parse(jsonMatch[0]);

  return {
    ai_summary: String(parsed.ai_summary || item.raw_summary).slice(0, 800),
    ai_action: String(parsed.ai_action || "No action — informational only.").slice(0, 400),
    severity: (parsed.severity || "low") as Severity,
    source_category: (parsed.source_category || "news") as SourceCategory,
    persona_relevance: Array.isArray(parsed.persona_relevance) ? parsed.persona_relevance : [],
    tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 5).map(String) : [],
  };
}
