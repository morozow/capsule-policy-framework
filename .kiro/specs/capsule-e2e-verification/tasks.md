# Implementation Plan: Capsule E2E Verification

## Overview

Build a browser-based E2E verification suite using `@playwright/test` as a standalone test runner against the live dev server. Playwright's built-in `webServer` config manages the full dev server lifecycle (spawn, health-check, kill) — no manual `globalSetup` is required. The suite covers four test files (render, boundary, scenario, theme), never touches `vitest.config.ts`, and exits 0 only when all assertions pass.

## Notes

### Delivery Gate Protocol — Standing Instruction

After every feature task in `capsule-bounded-case-review` and `capsule-case-review-ui`, run `npm run test:e2e` before marking the task done. Exit code 0 is the only acceptable completion signal. A non-zero exit means the task is incomplete regardless of code state. CI pipelines read the exit code directly — no log parsing required.

### Language Mandate

All implementation artifacts (source code, comments, test description strings, fixture data, CI scripts) MUST be written in English. This requirement is enforced by NFR 5.

### No Property-Based Tests

PBT does not apply to this feature. Every acceptance criterion describes a fixed user interaction sequence, a computed CSS spot-check, or a network payload inspection against two deterministic fixture states. There is no pure function over a large input space to exercise. See the design document "Testing Strategy" section for the full rationale.

### Runner Separation

`npm test` runs `vitest run` — unit and PBT tests in `src/**/*.test.ts`. `npm run test:e2e` runs `playwright test` — E2E tests in `e2e/tests/**/*.test.ts`. The two runners are completely independent and share no config or test files.

---

## Tasks

- [x] 1. Add `@playwright/test` to `package.json` and register the `test:e2e` script
  - Add `"@playwright/test": "^1.52.0"` to the `devDependencies` section of `package.json`
  - Add `"test:e2e": "playwright test"` to the `scripts` section of `package.json`
  - Do NOT modify `"test": "vitest run"` or `vitest.config.ts`
  - Run `npm install` to update `package-lock.json`
  - Run `npx playwright install chromium` to install the Chromium browser binary
  - _Requirements: 1.3, NFR 4_

- [x] 2. Add E2E output directories to `.gitignore`
  - Append the following entries to `.gitignore` under a `# E2E output` section comment:
    - `out/e2e-results/`
    - `playwright-report/`
  - _Requirements: NFR 2_

- [x] 3. Create `playwright.config.ts` at the repository root
  - Create the file with the following exact configuration:
    - `testDir: './e2e'`
    - `timeout: 15_000`
    - `retries: process.env.CI ? 2 : 0`
    - `reporter: [['list'], ['html', { open: 'never' }]]`
    - `use.baseURL: 'http://localhost:3000'`
    - `use.headless: process.env.E2E_HEADED !== 'true'`
    - `use.screenshot: 'only-on-failure'`
    - `use.trace: 'retain-on-failure'`
    - `use.video: 'off'`
    - `projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]`
    - `webServer.command: 'npm run dev'`
    - `webServer.url: 'http://localhost:3000'`
    - `webServer.reuseExistingServer: !process.env.CI`
    - `webServer.timeout: 30_000`
    - `outputDir: 'out/e2e-results'`
  - Completion criterion: `npx playwright test --list` lists test files without error
  - _Requirements: 1.3, 1.4, 2.1, 2.2, 2.3, 2.4, NFR 1, NFR 2, NFR 4_

- [x] 4. Create `e2e/fixtures/summary.fixture.ts` with typed fixture constants
  - Import `CaseSummaryDto` from `../../src/api/caseReviewApi`
  - Export `SUMMARY_TWO_MATERIALS: CaseSummaryDto` — deterministic two-material response:
    - `caseId: 'CR-2024-0315'`
    - `facts`: two entries — `{ fact: 'An unauthorized transaction appeared...', sourceId: 'mat-001' }` and `{ fact: 'Two support contacts were made...', sourceId: 'mat-002' }`
    - `unconfirmed`: one entry with `fact: 'The exact disputed transaction amount: $247.50'` and an appropriate `reason`
    - `requested`: one entry with `materialId: 'mat-003'`, `materialTitle: 'Payment statement'`, and a `why` string
    - `timestamp: '2024-03-15T10:00:00.000Z'`
  - Export `SUMMARY_THREE_MATERIALS: CaseSummaryDto` — deterministic three-material response:
    - `facts`: three entries — same mat-001 and mat-002 entries plus `{ fact: 'The exact disputed transaction amount: $247.50', sourceId: 'mat-003' }`
    - `unconfirmed: []`
    - `requested: []`
    - `timestamp: '2024-03-15T10:01:00.000Z'`
  - Invariant: `SUMMARY_TWO_MATERIALS.unconfirmed[0].fact` contains the substring `'$247.50'`
  - Invariant: `SUMMARY_THREE_MATERIALS.facts` contains an entry with `sourceId === 'mat-003'` and `fact` containing `'$247.50'`
  - _Requirements: 4.1–4.6, 6.1–6.4_

- [x] 5. Create `e2e/tests/console.render.test.ts` — Requirement 3
  - Import `test, expect` from `@playwright/test`
  - Group all tests under `test.describe('console page renders correctly', ...)`
  - Test `'no uncaught JS errors on load'`:
    - Declare `const errors: Error[] = []` and register `page.on('pageerror', (err) => errors.push(err))` before `page.goto('/console')`
    - Call `page.waitForLoadState('networkidle')`
    - Assert `expect(errors).toHaveLength(0)`
  - Test `'brand element "Capsule" is visible'`:
    - Navigate to `/console`
    - Assert `await expect(page.getByText('Capsule').first()).toBeVisible()`
  - Test `'all three Demo Material Set chips are visible'`:
    - Navigate to `/console`
    - Assert visibility of `page.getByText(/mat-001/)`, `page.getByText(/mat-002/)`, `page.getByText(/mat-003/)`
  - Test `'"Run review" button is present and disabled before selection'`:
    - Navigate to `/console`
    - Assert `page.getByRole('button', { name: 'Run review' })` is visible and disabled
  - Screenshots on failure are automatic via `screenshot: 'only-on-failure'` in `playwright.config.ts`
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5_

- [x] 6. Create `e2e/tests/boundary.test.ts` — Requirement 6
  - Import `test, expect` from `@playwright/test` and both fixture constants from `../fixtures/summary.fixture`
  - Group tests under `test.describe('boundary check: materialIds in POST /cases/review', ...)`
  - Test `'two-material selection sends only mat-001 and mat-002'`:
    - Declare `let capturedBody: Record<string, unknown> | null = null`
    - Register `page.route('**/cases/review', async (route) => { capturedBody = JSON.parse((await route.request().postData()) ?? '{}'); await route.fulfill({ json: SUMMARY_TWO_MATERIALS }); })`
    - Navigate to `/console`
    - Click `page.locator('[aria-pressed]').filter({ hasText: 'mat-001' })` and `mat-002` chip
    - Fill `page.getByLabel('Assignment message')` with `'Review the case materials.'`
    - Click `page.getByRole('button', { name: 'Run review' })`
    - Await `page.locator('[aria-label="Case review summary"]').waitFor({ state: 'visible' })`
    - Assert `capturedBody` is not null, `materialIds` has length 2, contains `'mat-001'` and `'mat-002'`, does not contain `'mat-003'`
    - Include actual `JSON.stringify(capturedBody)` in every `expect()` failure message as the second argument
  - Test `'three-material selection sends mat-001, mat-002, and mat-003'`:
    - Same interception pattern with `SUMMARY_THREE_MATERIALS`
    - Select all three chips, fill message, click run, await summary
    - Assert `materialIds` has length 3 and contains all three IDs
  - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_

- [x] 7. Create `e2e/tests/scenario.test.ts` — Requirement 4
  - Import `test, expect` from `@playwright/test` and both fixture constants from `../fixtures/summary.fixture`
  - Group tests under `test.describe('full case review scenario', ...)`
  - Test `'two-material run: Fact X in unconfirmed, mat-003 in requested'`:
    - Register `page.route('**/cases/review', (route) => route.fulfill({ json: SUMMARY_TWO_MATERIALS }))`
    - Navigate to `/console`
    - Select `mat-001` and `mat-002` chips, fill assignment message, click `"Run review"`
    - Await `page.locator('[aria-label="Case review summary"]').waitFor({ state: 'visible' })`
    - Assert `summary` is visible (Req 4.1)
    - Assert `summary.getByText(/mat-001|mat-002/).first()` is visible — sourceId chip from facts (Req 4.2)
    - Assert `summary.getByText(/\$247\.50/)` is visible — Fact X text in unconfirmed (Req 4.3)
    - Assert `summary.getByText(/mat-003/)` and `summary.getByText(/Payment statement/)` are visible in requested section (Req 4.4)
  - Test `'three-material run: Fact X confirmed in facts, unconfirmed empty'`:
    - Register `page.route('**/cases/review', (route) => route.fulfill({ json: SUMMARY_THREE_MATERIALS }))`
    - Navigate to `/console`
    - Select all three chips, fill message, click run, await summary
    - Assert `summary.getByText(/\$247\.50/)` is visible (Fact X now in facts) (Req 4.5)
    - Assert `summary.getByText('mat-003').first()` is visible as sourceId chip (Req 4.5)
    - Assert `summary.getByText('Unconfirmed')` is NOT visible — `SummaryPanel` conditionally renders this section only when `unconfirmed.length > 0` (Req 4.6)
  - Screenshots on failure are automatic via `screenshot: 'only-on-failure'`
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7_

- [x] 8. Create `e2e/tests/theme.test.ts` — Requirement 5
  - Import `test, expect` from `@playwright/test`
  - Group tests under `test.describe('theme visual parity', ...)`
  - Add `test.beforeEach(async ({ page }) => { await page.goto('/console'); await page.waitForLoadState('networkidle'); })`
  - Test `'page background color is #0a0c10 (ink-dark)'`:
    - `page.evaluate(() => window.getComputedStyle(document.body).backgroundColor)`
    - Assert value equals `'rgb(10, 12, 16)'`; include actual value in failure message
  - Test `'primary accent element color is #ffba66 (amber)'`:
    - `page.evaluate(...)` to find the first `aria-hidden` element whose `backgroundColor` is `'rgb(255, 186, 102)'` (the brand dot in the top-bar)
    - Assert the found color equals `'rgb(255, 186, 102)'`; include actual value in failure message
  - Test `'console feed area uses a monospace font-family'`:
    - `page.evaluate(...)` to walk children of `[aria-label="Agent console"]` and return the first `fontFamily` containing `'ui-monospace'`, `'SF Mono'`, `'Menlo'`, or `'monospace'`
    - Assert the returned value is not null; include `'No monospace font found in Agent console'` message
  - Test `'console panel has perspective transform active'`:
    - `page.evaluate(() => { const el = document.querySelector('.capsule-console-tilt'); return el ? window.getComputedStyle(el).transform : ''; })`
    - Assert value matches `/matrix3d/`; include actual transform value in failure message
  - All `expect()` calls pass the actual computed value as the second argument so failures are self-describing
  - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 9. Run the delivery gate — confirm the suite exits 0
  - Run `npm run test:e2e` (which executes `playwright test`)
  - Confirm exit code is 0
  - Confirm all four test files are discovered: `console.render.test.ts`, `boundary.test.ts`, `scenario.test.ts`, `theme.test.ts`
  - Confirm all tests in all four files pass
  - If any test fails: task is NOT complete — fix the failing test or the implementation, then re-run
  - _Requirements: 1.1, 1.2, 1.3, 1.4_

- [ ] 10. Create `e2e/tests/homepage.test.ts` — BUG-003 homepage redirect
  - Create the file `e2e/tests/homepage.test.ts`
  - Group all tests under `test.describe('homepage redirect', ...)`
  - Test `'navigating to / does not show scaffolding copy'`:
    - `await page.goto('/')`
    - `await page.waitForURL('**/console', { timeout: 5000 }).catch(() => {})` — wait for redirect if it happens, ignore timeout
    - Assert `await expect(page.getByText('AI Chat Application')).not.toBeVisible()`
    - Assert `await expect(page.getByText('Capsule').first()).toBeVisible()` — either brand or redirect target
  - Test `'/ redirects to /console or renders brand content'`:
    - `await page.goto('/')`
    - Await URL change OR brand text visible
    - Assert: final URL contains `/console` OR `page.getByText('Capsule')` is visible
  - Completion criterion: `npx playwright test homepage.test.ts` passes
  - _Requirements: 8.1, BUG-003 (`capsule-production-defects`) AC 2.3_

- [ ] 11. Bugfix delivery cycle — resolve BUG-001, BUG-002, BUG-003 and re-run full suite
  - See `capsule-production-defects` bugfix spec for all three fixes
  - Run `npm run test:e2e` — ALL five test files must pass: `console.render`, `boundary`, `scenario`, `homepage`, `theme`
  - If any test fails: fix the failing implementation, re-run — task is NOT done until exit 0
  - Record the first full passing run as the delivery confirmation for all three bugfix specs
  - Files modified:
    - `src/services/bedrock.service.ts` (BUG-001)
    - `.env.example` (BUG-001 — add `CAPSULE_MOCK_BEDROCK=true`)
    - `e2e/tests/theme.test.ts` (BUG-002 — add button color assertion)
    - `src/pages/HomePage.tsx` (BUG-003)
  - Completion criterion: `npm run test:e2e` exits 0, all 5 test files in the output show PASSED
  - _Requirements: 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 8.3, 8.4, 1.1, 1.2, 1.3, 1.4_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2", "3"] },
    { "id": 2, "tasks": ["4"] },
    { "id": 3, "tasks": ["5", "6", "7", "8", "10"] },
    { "id": 4, "tasks": ["9"] },
    { "id": 5, "tasks": ["11"] }
  ]
}
```
