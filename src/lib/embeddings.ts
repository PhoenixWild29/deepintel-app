// Embeddings for semantic search.
// Provider: OpenAI text-embedding-3-large at 1024 dimensions.
// 1024 was chosen to stay under pgvector's 2000-dim HNSW index limit
// (default text-embedding-3-large is 3072, requested down via the
// `dimensions` parameter — OpenAI reports near-zero quality loss at
// 1024 vs 3072 on retrieval benchmarks).

const MODEL = "text-embedding-3-large";
const DIMENSIONS = 1024;
const MAX_INPUT_CHARS = 8000; // ~2000 tokens, well under model's 8192-token cap

interface OpenAIEmbeddingResponse {
  data: { embedding: number[]; index: number }[];
  usage: { prompt_tokens: number; total_tokens: number };
}

function getApiKey(): string | undefined {
  const k = process.env.OPENAI_API_KEY;
  if (!k && typeof window === "undefined") {
    console.warn("[embeddings] OPENAI_API_KEY missing — embeddings will return null until set.");
  }
  return k;
}

async function callOpenAI(input: string | string[]): Promise<number[][] | null> {
  const apiKey = getApiKey();
  if (!apiKey) return null;
  try {
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: MODEL,
        input,
        dimensions: DIMENSIONS,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.warn(`[embeddings] HTTP ${res.status}: ${body.slice(0, 300)}`);
      return null;
    }
    const data = (await res.json()) as OpenAIEmbeddingResponse;
    // Sort by .index defensively — OpenAI says responses come back in
    // request order, but we don't want a quiet correctness bug here.
    return data.data
      .slice()
      .sort((a, b) => a.index - b.index)
      .map((d) => d.embedding);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[embeddings] error:`, msg);
    return null;
  }
}

/** Embed a single string. Returns null on failure (do NOT throw — callers want graceful degradation). */
export async function embed(input: string): Promise<number[] | null> {
  const text = input.slice(0, MAX_INPUT_CHARS);
  const result = await callOpenAI(text);
  return result?.[0] ?? null;
}

/** Embed N strings in one HTTP call. Returns array same length as input; failed entries are null. */
export async function embedMany(inputs: string[]): Promise<(number[] | null)[]> {
  if (inputs.length === 0) return [];
  const texts = inputs.map((t) => (t || "").slice(0, MAX_INPUT_CHARS));
  const result = await callOpenAI(texts);
  if (!result) return inputs.map(() => null);
  // Pad with nulls if response shorter than expected (shouldn't happen but be defensive).
  const out: (number[] | null)[] = [];
  for (let i = 0; i < inputs.length; i++) out.push(result[i] ?? null);
  return out;
}

export const EMBEDDING_DIMENSIONS = DIMENSIONS;
export const EMBEDDING_MODEL = MODEL;
