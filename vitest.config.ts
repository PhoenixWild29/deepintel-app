import { defineConfig } from "vitest/config";
import tsconfigPaths from "vite-tsconfig-paths";

// Unit tests run in the node environment (the first target, reasonAndStore,
// is pure server logic). tsconfigPaths resolves the @/* alias from
// tsconfig.json so test files and the SUT share the same import paths.
export default defineConfig({
  plugins: [tsconfigPaths()],
  test: {
    globals: false,
    environment: "node",
    include: ["src/**/*.test.ts"],
    clearMocks: true,
    restoreMocks: true,
  },
});
