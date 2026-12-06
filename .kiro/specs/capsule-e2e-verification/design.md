# Design Document

## Overview

The `capsule-e2e-verification` suite is a browser-based automated verification harness that proves feature delivery end to end: a real Chromium instance navigates the running application, exercises the UI, and asserts rendered output, computed CSS, and outbound network payloads. The suite uses `@playwright/test` as a standalone test runner — a separate tool from the existing vitest unit/PBT suite.

**Tool separation and rationale.** `vitest browser mode` runs tests _inside_ its own Vite dev server as component tests; `page.goto()` to an external URL terminates the test session (vitest issue #7875, confirmed). It is a component testing tool, not an E2E runner. `@playwright/test` is the correct tool for: navigate to running app → real Chromium → real network → assert rendered output. This is the standard industry pattern for exactly this use case.

**Delivery gate rule.** A feature task is not marked done until `npm run test:e2e` exits 0. Exit 0 means the browser verified the feature; non-zero means it did not, regardless of code state.

---

## Architecture

### Execution Flow

```mermaid
flowchart TD
    A["npm run test:e2e"] --> B["playwright test"]
    B --> C["Load playwright.config.ts"]
    C --> D["webServer: spawn 'npm run dev'\nwait http://localhost:3000 2xx (30s timeout)"]
    D -->|HTTP 2xx received| E["Chromium (headless) launches"]
    D -->|30 s elapsed, no 2xx| F["Fail suite: 'Dev server did not become ready within 30 seconds'\nkill spawned process"]
    E --> G["Run test files in e2e/tests/"]
    G --> H["console.render.test.ts (Req 3)"]
    G --> I["boundary.test.ts (Req 6)"]
    G --> J["scenario.test.ts (Req 4)"]
    G --> K["theme.test.ts (Req 5)"]
    H & I & J & K --> L["Collect results\nScreenshots saved on failure\nHTML report written to playwright-report/"]
    L --> M["webServer process killed\nPort 3000 released"]
```

### Project Config Separation

```
package.json
  "test"     → vitest run       (unit + PBT; src/**/*.test.ts)
  "test:e2e" → playwright test  (E2E; e2e/tests/**/*.test.ts)
```

The two runners are completely independent. Playwright's `testDir: './e2e'` has no overlap with vitest's `include` patterns. `npm test` never runs E2E files; `npm run test:e2e` never runs unit files.

---

## Components and Interfaces

### `playwright.config.ts` (CREATE, root level)

The single Playwright configuration file. `webServer` manages the full dev server lifecycle — start, health-check, and kill — with no manual `globalSetup` needed.

```typescript
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 15_000,
  retries: process.env.CI ? 2 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://localhost:3000',
    headless: process.env.E2E_HEADED !== 'true',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  outputDir: 'out/e2e-results',
});
```

Key invariants:
- `headless: process.env.E2E_HEADED !== 'true'` satisfies NFR 1 — CI runs headless by default; local developers set `E2E_HEADED=true` without touching any config file.
- `webServer.reuseExistingServer: !process.env.CI` — locally reuses a running dev server (no port conflict); in CI always spawns a fresh one.
- `webServer.timeout: 30_000` — Playwright polls `url` with GET until 2xx or 30 s. On timeout it fails the suite with a clear message, satisfying Req 2.3.
- `screenshot: 'only-on-failure'` — screenshots are saved automatically on assertion failure (NFR 2). No per-test afterEach hook is required.
- `trace: 'retain-on-failure'` — Playwright trace files are saved on failure for deeper debugging.
- `outputDir: 'out/e2e-results'` — test artifacts land in the gitignored `out/` tree.
- `retries: 2` in CI only — guards against rare timing flakiness without hiding real failures locally.

### New npm Script

**`package.json`** addition:

```json
"test:e2e": "playwright test"
```

The existing `"test": "vitest run"` entry is **not modified**.

### New devDependency

```json
"@playwright/test": "^1.52.0"
```

After install, a one-time browser binary download is required:

```bash
npx playwright install chromium
```

This must be documented in the project README and added to CI setup steps.

---

## Data Models

### File Structure

```
e2e/
  fixtures/
    summary.fixture.ts     ← CaseSummaryDto JSON for 2-material and 3-material responses
  tests/
    console.render.test.ts (Req 3)
    boundary.test.ts       (Req 6)
    scenario.test.ts       (Req 4)
    theme.test.ts          (Req 5)
playwright.config.ts
```

### Fixture Constants (`e2e/fixtures/summary.fixture.ts`, CREATE)

These two fixtures are the deterministic responses injected via `page.route()` in `scenario.test.ts` and `boundary.test.ts`. They precisely model the two states required by Requirement 4 and reflect the Fact X invariant documented in `src/fixtures/demo-materials.ts`.

Both constants conform to `CaseSummaryDto` from `src/api/caseReviewApi.ts`.

```typescript
import type { CaseSummaryDto } from '../../src/api/caseReviewApi';

/**
 * Deterministic response for a two-material review (mat-001 + mat-002).
 *
 * Fact X ("The exact disputed transaction amount: $247.50") is NOT confirmable
 * without mat-003, so it appears in unconfirmed[]. mat-003 / "Payment statement"
 * is listed in requested[].
 */
export const SUMMARY_TWO_MATERIALS: CaseSummaryDto = {
  caseId: 'CR-2024-0315',
  facts: [
    {
      fact: 'An unauthorized transaction appeared on the account on 2024-03-10.',
      sourceId: 'mat-001',
    },
    {
      fact: 'Two support contacts were made (2024-03-12 chat, 2024-03-14 phone); escalation ticket TKT-98821 is open.',
      sourceId: 'mat-002',
    },
  ],
  unconfirmed: [
    {
      fact: 'The exact disputed transaction amount: $247.50',
      reason: 'Amount not present in the selected materials; payment statement required.',
    },
  ],
  requested: [
    {
      materialId: 'mat-003',
      materialTitle: 'Payment statement',
      why: 'Required to confirm the exact transaction amount of the disputed charge.',
    },
  ],
  timestamp: '2024-03-15T10:00:00.000Z',
};

/**
 * Deterministic response for a three-material review (mat-001 + mat-002 + mat-003).
 *
 * Fact X is now confirmed with sourceId "mat-003". unconfirmed[] is empty.
 */
export const SUMMARY_THREE_MATERIALS: CaseSummaryDto = {
  caseId: 'CR-2024-0315',
  facts: [
    {
      fact: 'An unauthorized transaction appeared on the account on 2024-03-10.',
      sourceId: 'mat-001',
    },
    {
      fact: 'Two support contacts were made (2024-03-12 chat, 2024-03-14 phone); escalation ticket TKT-98821 is open.',
      sourceId: 'mat-002',
    },
    {
      fact: 'The exact disputed transaction amount: $247.50',
      sourceId: 'mat-003',
    },
  ],
  unconfirmed: [],
  requested: [],
  timestamp: '2024-03-15T10:01:00.000Z',
};
```

**Fixture invariants:**
- `SUMMARY_TWO_MATERIALS.unconfirmed[0].fact` contains the substring `'$247.50'` — Fact X identity string.
- `SUMMARY_TWO_MATERIALS.requested[0].materialId === 'mat-003'` and `materialTitle === 'Payment statement'`.
- `SUMMARY_THREE_MATERIALS.facts` contains an entry with `sourceId === 'mat-003'` and `fact` containing `'$247.50'`.
- `SUMMARY_THREE_MATERIALS.unconfirmed` is empty — Fact X is confirmed.

---

## Test File Map

### Locator Reference

These locators are grounded in the actual source; do not invent alternatives.

| Element | Playwright Locator |
|---|---|
| Brand text "Capsule" | `page.getByText('Capsule')` (top-bar `Typography`) |
| Material chip (unselected) | `page.getByText(/mat-001/)` or `page.locator('[aria-pressed]').filter({ hasText: 'mat-001' })` |
| Material chip (selected) | `page.locator('[aria-pressed="true"]').filter({ hasText: 'mat-001' })` |
| Assignment message textarea | `page.getByLabel('Assignment message')` |
| Run review button | `page.getByRole('button', { name: 'Run review' })` |
| Agent console panel | `page.getByRole('region', { name: 'Agent console' })` |
| Case review summary section | `page.locator('[aria-label="Case review summary"]')` |
| Console tilt element | `page.locator('.capsule-console-tilt')` |

The `aria-label="Case review summary"` `Box` and the `aria-label="Agent console"` `Paper` are established in `ConsolePage.tsx`. The class name `capsule-console-tilt` comes from `CapsuleEffectClass.ConsoleTilt` in `capsule.effects.ts`.

---

### `e2e/tests/console.render.test.ts` — Requirement 3

Covers: page renders without JS errors; brand text visible; all three Demo Material Set chips present; "Run review" button present and disabled before selection.

**JS error detection pattern** — register `page.on('pageerror', ...)` before `page.goto()` so any uncaught browser exception is captured:

```typescript
import { test, expect } from '@playwright/test';

test.describe('console page renders correctly', () => {
  test('no uncaught JS errors on load', async ({ page }) => {
    const errors: Error[] = [];
    page.on('pageerror', (err) => errors.push(err));

    await page.goto('/console');
    await page.waitForLoadState('networkidle');

    expect(errors).toHaveLength(0);
  });

  test('brand element "Capsule" is visible', async ({ page }) => {
    await page.goto('/console');
    await expect(page.getByText('Capsule').first()).toBeVisible();
  });

  test('all three Demo Material Set chips are visible', async ({ page }) => {
    await page.goto('/console');
    await expect(page.getByText(/mat-001/)).toBeVisible();
    await expect(page.getByText(/mat-002/)).toBeVisible();
    await expect(page.getByText(/mat-003/)).toBeVisible();
  });

  test('"Run review" button is present and disabled before selection', async ({ page }) => {
    await page.goto('/console');
    const button = page.getByRole('button', { name: 'Run review' });
    await expect(button).toBeVisible();
    await expect(button).toBeDisabled();
  });
});
```

Screenshots on failure are automatic via `screenshot: 'only-on-failure'` in `playwright.config.ts`, satisfying Req 3.5.

---

### `e2e/tests/boundary.test.ts` — Requirement 6

Covers: network interception of `POST /cases/review`; asserts `materialIds` exactly matches the UI selection for the two-material case and the three-material case.

**Strategy.** Use a single `page.route()` handler that (1) captures the request body before fulfilling it and (2) fulfills immediately with the appropriate fixture. This eliminates real Bedrock calls while preserving the ability to inspect the outbound payload (NFR 3). The captured body is included in failure messages via `expect.soft` and inline context.

```typescript
import { test, expect } from '@playwright/test';
import { SUMMARY_TWO_MATERIALS, SUMMARY_THREE_MATERIALS } from '../fixtures/summary.fixture';

test.describe('boundary check: materialIds in POST /cases/review', () => {
  test('two-material selection sends only mat-001 and mat-002', async ({ page }) => {
    let capturedBody: Record<string, unknown> | null = null;

    await page.route('**/cases/review', async (route) => {
      capturedBody = JSON.parse((await route.request().postData()) ?? '{}');
      await route.fulfill({ json: SUMMARY_TWO_MATERIALS });
    });

    await page.goto('/console');

    // Select mat-001 and mat-002
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.getByLabel('Assignment message').fill('Review the case materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    // Wait for summary to confirm the route fired
    await page.locator('[aria-label="Case review summary"]').waitFor({ state: 'visible' });

    expect(capturedBody, `Captured request body: ${JSON.stringify(capturedBody)}`).not.toBeNull();
    const ids = (capturedBody as any).materialIds as string[];
    expect(ids, `materialIds was: ${JSON.stringify(ids)}`).toHaveLength(2);
    expect(ids).toContain('mat-001');
    expect(ids).toContain('mat-002');
    expect(ids).not.toContain('mat-003');
  });

  test('three-material selection sends mat-001, mat-002, and mat-003', async ({ page }) => {
    let capturedBody: Record<string, unknown> | null = null;

    await page.route('**/cases/review', async (route) => {
      capturedBody = JSON.parse((await route.request().postData()) ?? '{}');
      await route.fulfill({ json: SUMMARY_THREE_MATERIALS });
    });

    await page.goto('/console');

    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-003' }).click();
    await page.getByLabel('Assignment message').fill('Review all three materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    await page.locator('[aria-label="Case review summary"]').waitFor({ state: 'visible' });

    const ids = (capturedBody as any).materialIds as string[];
    expect(ids, `materialIds was: ${JSON.stringify(ids)}`).toHaveLength(3);
    expect(ids).toContain('mat-001');
    expect(ids).toContain('mat-002');
    expect(ids).toContain('mat-003');
  });
});
```

The actual captured request body is included in every assertion failure message via the second argument to `expect()`, satisfying Req 6.5.

---

### `e2e/tests/scenario.test.ts` — Requirement 4

Covers: full two-step user scenario — (1) select mat-001 + mat-002, run review → assert Summary Panel, Fact X in `unconfirmed[]`, mat-003 in `requested[]`; (2) add mat-003, re-run → assert Fact X in `facts[]` with `sourceId === 'mat-003'`, `unconfirmed[]` empty.

**Why `page.route()` is correct here, not a workaround.** `BedrockService` requires real AWS credentials and network access. Mocking the API response verifies the UI rendering of `CaseSummaryDto` — the responsibility of this feature. Backend logic (boundary enforcement, Bedrock invocation) is covered by unit/PBT tests in `capsule-bounded-case-review`. This is the standard separation: E2E tests verify full-stack UI wiring; unit tests verify pure logic.

```typescript
import { test, expect } from '@playwright/test';
import { SUMMARY_TWO_MATERIALS, SUMMARY_THREE_MATERIALS } from '../fixtures/summary.fixture';

test.describe('full case review scenario', () => {
  test('two-material run: Fact X in unconfirmed, mat-003 in requested', async ({ page }) => {
    await page.route('**/cases/review', (route) =>
      route.fulfill({ json: SUMMARY_TWO_MATERIALS }),
    );

    await page.goto('/console');

    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.getByLabel('Assignment message').fill('Review the case materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    const summary = page.locator('[aria-label="Case review summary"]');
    await summary.waitFor({ state: 'visible' });

    // Summary Panel appears (Req 4.1)
    await expect(summary).toBeVisible();

    // Facts section contains a sourceId chip for mat-001 or mat-002 (Req 4.2)
    await expect(summary.getByText(/mat-001|mat-002/).first()).toBeVisible();

    // Unconfirmed section contains Fact X (Req 4.3)
    await expect(summary.getByText(/\$247\.50/)).toBeVisible();

    // Requested section names mat-003 / "Payment statement" (Req 4.4)
    await expect(summary.getByText(/mat-003/)).toBeVisible();
    await expect(summary.getByText(/Payment statement/)).toBeVisible();
  });

  test('three-material run: Fact X confirmed in facts, unconfirmed empty', async ({ page }) => {
    await page.route('**/cases/review', (route) =>
      route.fulfill({ json: SUMMARY_THREE_MATERIALS }),
    );

    await page.goto('/console');

    await page.locator('[aria-pressed]').filter({ hasText: 'mat-001' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-002' }).click();
    await page.locator('[aria-pressed]').filter({ hasText: 'mat-003' }).click();
    await page.getByLabel('Assignment message').fill('Review all three materials.');
    await page.getByRole('button', { name: 'Run review' }).click();

    const summary = page.locator('[aria-label="Case review summary"]');
    await summary.waitFor({ state: 'visible' });

    // Fact X appears with sourceId mat-003 chip (Req 4.5)
    await expect(summary.getByText(/\$247\.50/)).toBeVisible();
    await expect(summary.getByText('mat-003').first()).toBeVisible();

    // Unconfirmed section is empty (Req 4.6): the "Unconfirmed" header
    // must not appear in the rendered SummaryPanel when unconfirmed[] is empty
    await expect(summary.getByText('Unconfirmed')).not.toBeVisible();
  });
});
```

Screenshots on failure are automatic via `screenshot: 'only-on-failure'`, satisfying Req 4.7.

---

### `e2e/tests/theme.test.ts` — Requirement 5

Covers: computed CSS checks for background color, accent color, monospace font-family, and the console panel perspective transform.

**Color serialization.** Chromium serializes all computed colors to `rgb(r, g, b)` form. Tests assert the numeric RGB triple derived from the reference hex constants in `capsule.theme.ts`: `#0a0c10` → `rgb(10, 12, 16)`; `#ffba66` → `rgb(255, 186, 102)`. This is exact matching — Chromium's color serialization is deterministic across minor versions.

**Transform assertion.** The `capsule-console-tilt` class applies `perspective(900px) rotateY(-3deg) rotateX(2deg)` via `CapsuleGlobalEffects`. Chromium resolves this as `matrix3d(...)`. The test asserts the computed `transform` contains `matrix3d`, confirming the 3D perspective is active.

```typescript
import { test, expect } from '@playwright/test';

test.describe('theme visual parity', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/console');
    await page.waitForLoadState('networkidle');
  });

  test('page background color is #0a0c10 (ink-dark)', async ({ page }) => {
    const bg = await page.evaluate(() =>
      window.getComputedStyle(document.body).backgroundColor,
    );
    expect(bg, `Actual background: ${bg}`).toBe('rgb(10, 12, 16)');
  });

  test('primary accent element color is #ffba66 (amber)', async ({ page }) => {
    // The brand dot in the top-bar carries backgroundColor: CAPSULE_PALETTE.accent.
    // It is aria-hidden; query by its parent Stack then the Box sibling.
    const accentColor = await page.evaluate(() => {
      // Brand dot: first div in the top-bar Stack with backgroundColor set to amber.
      const dots = Array.from(document.querySelectorAll<HTMLElement>('[aria-hidden="true"]'));
      const accentDot = dots.find(
        (el) => window.getComputedStyle(el).backgroundColor === 'rgb(255, 186, 102)',
      );
      return accentDot ? window.getComputedStyle(accentDot).backgroundColor : null;
    });
    expect(accentColor, `Actual accent color: ${accentColor}`).toBe('rgb(255, 186, 102)');
  });

  test('console feed area uses a monospace font-family', async ({ page }) => {
    const fontFamily = await page.evaluate(() => {
      const console = document.querySelector('[aria-label="Agent console"]');
      if (!console) return null;
      // Walk text-bearing children to find any element with a monospace font
      const elements = console.querySelectorAll<HTMLElement>('*');
      for (const el of elements) {
        const ff = window.getComputedStyle(el).fontFamily;
        if (
          ff.includes('ui-monospace') ||
          ff.includes('SF Mono') ||
          ff.includes('Menlo') ||
          ff.includes('monospace')
        ) {
          return ff;
        }
      }
      return null;
    });
    expect(fontFamily, `No monospace font found in Agent console`).not.toBeNull();
  });

  test('console panel has perspective transform active', async ({ page }) => {
    const transform = await page.evaluate(() => {
      const el = document.querySelector('.capsule-console-tilt');
      return el ? window.getComputedStyle(el).transform : '';
    });
    expect(
      transform,
      `Actual transform: ${transform}`,
    ).toMatch(/matrix3d/);
  });
});
```

The actual computed CSS value is included in every assertion via the second argument to `expect()`, satisfying Req 5.5.

---

## Error Handling

### Server Startup Failure (Req 2.3)

Playwright's `webServer` integration handles this natively. If `url` does not return HTTP 2xx within `timeout: 30_000` ms, Playwright fails the entire suite before any test file is loaded and prints the following to stderr:

```
Error: dev server not started within 30000ms
```

The spawned process is killed automatically. No test file is executed. The exit code is non-zero.

### Port Conflict — Local Development

`reuseExistingServer: !process.env.CI` resolves the conflict: when a dev server is already running on port 3000 locally, Playwright reuses it without spawning a second one. In CI, `reuseExistingServer: false` forces a fresh spawn and fails fast if the port is already occupied.

### Screenshot on Failure (NFR 2)

`screenshot: 'only-on-failure'` in `playwright.config.ts` triggers Playwright's built-in screenshot capture on any assertion failure. Screenshots are written to `out/e2e-results/<test-name>/test-failed-*.png`. No per-test afterEach hook is required.

### Trace on Failure

`trace: 'retain-on-failure'` writes a `.zip` trace file alongside the screenshot. The Playwright Trace Viewer (`npx playwright show-trace`) can replay the failing test's DOM, network, and console state.

### Failure Message Enrichment (Req 5.5, Req 6.5)

`boundary.test.ts` and `theme.test.ts` include the actual intercepted/computed value in every `expect()` failure message via the second argument (`expect(value, 'context message')`). This ensures the failing test output names the actual value without requiring the developer to open the trace.

---

## Testing Strategy

### Why Property-Based Testing Does Not Apply

See the Correctness Properties section above. The feature is a test infrastructure layer: its acceptance criteria are UI smoke checks, example-based interaction scenarios, fixed-palette CSS assertions, and network payload spot-checks. PBT is not appropriate for any of these.

### Test Classification per Requirement

| Requirement | Test File | Classification |
|---|---|---|
| Req 1 — Delivery gate | Process rule, no code artifact | N/A |
| Req 2 — Server lifecycle | `playwright.config.ts` webServer | SMOKE |
| Req 3 — Console renders | `console.render.test.ts` | EXAMPLE |
| Req 4 — Full scenario | `scenario.test.ts` | INTEGRATION / EXAMPLE |
| Req 5 — Theme CSS | `theme.test.ts` | EXAMPLE |
| Req 6 — Boundary network check | `boundary.test.ts` | INTEGRATION / EXAMPLE |

### Unit Tests (Existing Suite — `npm test`)

The existing vitest unit suite covers pure logic layers (boundary service, state machine, view-model builder). E2E tests do not duplicate those assertions. They verify the full-stack wiring that unit tests cannot reach: browser rendering, real HTTP round-trips, computed CSS, and UI interaction sequences.

### Delivery Gate Protocol (Req 1)

This is a process rule enforced by exit code:

1. After implementing any feature task in `capsule-bounded-case-review` or `capsule-case-review-ui`, run `npm run test:e2e`.
2. Confirm exit code 0.
3. Only then mark the task done.

If the suite exits non-zero, the task is incomplete regardless of code state. CI pipelines read the exit code directly (NFR 4). No log parsing is required.

---

## Files to Create or Modify

| Action | Path |
|---|---|
| CREATE | `playwright.config.ts` |
| CREATE | `e2e/fixtures/summary.fixture.ts` |
| CREATE | `e2e/tests/console.render.test.ts` |
| CREATE | `e2e/tests/boundary.test.ts` |
| CREATE | `e2e/tests/scenario.test.ts` |
| CREATE | `e2e/tests/theme.test.ts` |
| MODIFY | `package.json` — add `"test:e2e": "playwright test"` script; add `"@playwright/test": "^1.52.0"` to `devDependencies` |
| MODIFY | `.gitignore` — add `out/e2e-results/`, `playwright-report/` |

### New Dependencies (exact install commands)

```bash
npm install --save-dev @playwright/test@^1.52.0
npx playwright install chromium
```

`@playwright/test@^1.52.0` is a standalone package — it does not depend on or conflict with the installed `vitest@5.1.2`.

---

## Risk Table

| Risk | Likelihood | Mitigation |
|---|---|---|
| Chromium binary not installed | Medium | `npx playwright install chromium` documented in README and CI setup step |
| Dev server slow start (> 5 s) | Low | `webServer.timeout: 30_000` provides 30 s budget; typical startup is 2–5 s |
| Port 3000 conflict locally | Low | `reuseExistingServer: !process.env.CI` reuses a running server instead of failing |
| Real Bedrock call attempted in scenario/boundary tests | High without mitigation | `page.route('**/cases/review', ...)` intercepts and fulfills before the request reaches the network; no AWS credentials needed (NFR 3) |
| Computed CSS color format varies | Negligible | Chromium always serializes to `rgb(r, g, b)` for `backgroundColor`; RGB triples derived from palette hex constants are stable |
| `matrix3d` not present if CSS transform not applied | Low | Confirm `CapsuleGlobalEffects` is mounted in the app before the test runs; `waitForLoadState('networkidle')` ensures styles are applied |
| Selector fragility on chip locator | Low | Chips carry `aria-pressed` attribute (from `CaseReviewPanel`); `page.locator('[aria-pressed]').filter({ hasText: 'mat-001' })` is structural, not text-exact |
| `SummaryPanel` heading "Unconfirmed" absent in empty-unconfirmed case | Confirmed by source | `SummaryPanel` conditionally renders the section only when `unconfirmed.length > 0`; `expect(…).not.toBeVisible()` is the correct assertion |
