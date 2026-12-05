import { defineConfig } from "vitest/config";

/**
 * Vitest configuration for the capsule-policy-framework workspace.
 *
 * - jsdom environment: supports React component tests (RTL) and the
 *   existing property tests for handlers.
 * - globals: true: allows describe/it/expect usage without per-file imports.
 * - Setup file registers @testing-library/jest-dom matchers.
 */
export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    // Allows `yarn test` to exit 0 before the first UI-spec test files land.
    passWithNoTests: true,
    setupFiles: ["src/test/setup.ts"],
    // `src/handlers/__tests__` contains Jest-based property tests from the
    // `capsule-bounded-case-review` spec (they import `@jest/globals`,
    // which only resolves inside Jest). Vitest owns the new UI-spec tests.
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    exclude: ["node_modules/**", "src/handlers/__tests__/**"],
  },
});
