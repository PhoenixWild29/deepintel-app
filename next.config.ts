import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
  // RE-1: the /api/revenue-engine/strategy route reads
  // Strategic_Revenue_Engine_Plan.md from disk to render the Strategy.md
  // pane verbatim. Vercel/Next output-file-tracing doesn't follow
  // dynamic fs.readFile() paths, so we list the file explicitly here.
  outputFileTracingIncludes: {
    "/api/revenue-engine/strategy": [
      "./Strategic_Revenue_Engine/Strategic_Revenue_Engine_Plan.md",
    ],
  },
};

export default nextConfig;
