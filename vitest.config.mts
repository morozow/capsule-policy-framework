import { defineConfig } from "vitest/config";

/**
 * Vitest configuration for the capsule-policy-framework workspace.
 *
 * Environment strategy:
 * - Global environment is "node" to avoid loading jsdom everywhere.
 * - Test files that need DOM APIs declare it inline:
 *   // @vitest-environment jsdom
 * - This prevents jsdom/undici from being loaded in worker threads,
 *   which crashes on Node >= 22 (zstd decompressor unavailable).
 *
 * Pool strategy:
 * - forks pool: each test file runs in a separate child process.
 *   Required for files using @vitest-environment jsdom because the
 *   jsdom+undici combination cannot be loaded in worker threads on
 *   Node 22. On Node 20 CI runners, forks pool works correctly.
 *
 * Coverage:
 * - v8 provider. Reports: text summary, lcov (for Codecov), json.
 */
export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    pool: "forks",
    passWithNoTests: true,
    setupFiles: ["src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // src/handlers/__tests__ contains Jest-based property tests that
    // import @jest/globals — excluded from Vitest, run via jest instead.
    exclude: ["node_modules/**", "src/handlers/__tests__/**"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json"],
      reportsDirectory: "coverage",
      include: ["src/**/*.{ts,tsx}"],
      exclude: [
        "src/**/*.d.ts",
        "src/**/__tests__/**",
        "src/test/**",
        "node_modules/**",
      ],
    },
  },
});
