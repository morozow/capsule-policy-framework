import { defineConfig } from "vitest/config";

/**
 * Vitest configuration for the capsule-policy-framework workspace.
 *
 * - jsdom environment: supports React component tests (RTL) and the
 *   existing property tests for handlers.
 * - globals: true: allows describe/it/expect usage without per-file imports.
 * - Setup file registers @testing-library/jest-dom matchers.
 * - coverage: v8 provider writes lcov + json reports to coverage/.
 * - pool: forks — each test file runs in a child process instead of a
 *   worker thread. Required because jsdom bundles undici, which crashes
 *   during worker-thread initialization on Node >= 22 (zstd decompressor
 *   not available in that context). forks pool avoids the crash entirely.
 */
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    pool: "forks",
    // Allows `yarn test` to exit 0 before the first UI-spec test files land.
    passWithNoTests: true,
    setupFiles: ["src/test/setup.ts"],
    // `src/handlers/__tests__` contains Jest-based property tests from the
    // `capsule-bounded-case-review` spec (they import `@jest/globals`,
    // which only resolves inside Jest). Vitest owns the new UI-spec tests.
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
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
