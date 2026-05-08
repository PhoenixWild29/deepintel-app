import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
  // RE-1 + SD-1: strategy-md.ts reads the Plan file from disk as the
  // fallback path when the DB-backed strategy_versions read fails or
  // returns no approved row. Vercel/Next output-file-tracing doesn't
  // follow dynamic fs.readFile() paths, so we list the Plan file
  // explicitly for every route that may invoke getStrategyMarkdown().
  //
  // Codex SD-1 tightener #6: this list covers every route that may
  // fall back to the Plan extract. Today that's the strategy reader
  // plus the three downstream generation / oversight routes that
  // hydrate Strategy.md before the LLM call.
  outputFileTracingIncludes: {
    "/api/revenue-engine/strategy": [
      "./Strategic_Revenue_Engine/Strategic_Revenue_Engine_Plan.md",
    ],
    "/api/revenue-engine/implementation": [
      "./Strategic_Revenue_Engine/Strategic_Revenue_Engine_Plan.md",
    ],
    "/api/revenue-engine/outreach": [
      "./Strategic_Revenue_Engine/Strategic_Revenue_Engine_Plan.md",
    ],
    "/api/revenue-engine/oversight-flags/[id]/regenerate": [
      "./Strategic_Revenue_Engine/Strategic_Revenue_Engine_Plan.md",
    ],
  },
};

export default nextConfig;
