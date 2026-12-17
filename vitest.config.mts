import { defineConfig } from "vitest/config";

// Convex function tests (convex-test runs functions against an in-memory database with the real
// schema). Run with `pnpm test:convex`. Pure tsx assert scripts stay in scripts/*.test.ts.
export default defineConfig({
  test: {
    environment: "edge-runtime",
    include: ["tests/convex/**/*.test.ts", "tests/care/**/*.test.ts"],
    server: { deps: { inline: ["convex-test"] } },
  },
});
