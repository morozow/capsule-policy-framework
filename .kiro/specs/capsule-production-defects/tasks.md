# Implementation Plan

## Overview

Six tasks fix three production defects (BUG-001, BUG-002, BUG-003) across five files. The first two tasks establish exploration and preservation tests before any code changes. Tasks 3–5 implement the fixes in dependency order: BUG-001 (`bedrock.service.ts` + `.env.example`) first, BUG-002 (`App.tsx` + `theme.test.ts`) second, BUG-003 (`HomePage.tsx`) third. Task 6 is the delivery gate that requires all five E2E test files from `capsule-e2e-verification` to exist and all tests to pass with `CAPSULE_MOCK_BEDROCK=true`.

## Tasks

- [ ] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - `invokeCaseReview` throws without credentials and without mock guard
  - **CRITICAL**: This test MUST FAIL on unfixed code — failure confirms the bug exists
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: This test encodes the expected behavior — it will validate the fix when it passes after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bug exists in BUG-001, BUG-002, and BUG-003
  - **Scoped PBT Approach**: For BUG-001, scope to concrete failing case: `CAPSULE_MOCK_BEDROCK` unset + no AWS creds → `invokeCaseReview` throws `CredentialsProviderError`; for BUG-002, assert `button.backgroundColor !== 'rgb(255, 186, 102)'` on unfixed code; for BUG-003, assert `page.url()` stays at `/` and DOM renders content on unfixed code
  - Test that `invokeCaseReview` with no credentials and no mock flag raises an error (from `isBugCondition_001` in bugfix.md)
  - Test that "Run review" button computed color is not `rgb(255, 186, 102)` (from `isBugCondition_002`)
  - Test that navigating to `/` does not redirect to `/console` (from `isBugCondition_003`)
  - Run tests on UNFIXED code
  - **EXPECTED OUTCOME**: Tests FAIL (this is correct — it proves the bugs exist)
  - Document counterexamples found to understand root cause
  - Mark task complete when tests are written, run, and failure is documented
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.7, 1.8_

- [ ] 2. Write preservation property tests (BEFORE implementing fix)
  - **Property 2: Preservation** - Production Bedrock path, existing theme rules, and `/console` route unchanged
  - **IMPORTANT**: Follow observation-first methodology
  - Observe: with valid AWS credentials and `CAPSULE_MOCK_BEDROCK` unset, `invokeCaseReview` calls `InvokeModelCommand` and returns a real response (Preservation Req 3.1)
  - Observe: `BedrockService.invoke` (chat path) is unaffected by any `invokeCaseReview` changes (Preservation Req 3.2)
  - Observe: existing `theme.test.ts` assertions (background color `rgb(10,12,16)`, accent dot `rgb(255,186,102)`, monospace font, perspective transform) pass on unfixed code (Preservation Req 3.5)
  - Observe: `/console` renders `ConsolePage` correctly on unfixed code (Preservation Req 3.6)
  - Write property-based test: for all `selectedMaterialIds` arrays where `CAPSULE_MOCK_BEDROCK` is absent and credentials are present, `invokeCaseReview` behavior is unchanged
  - Write property-based test: for all themed elements other than `cta button backgroundColor`, computed styles are unchanged
  - Verify all preservation tests PASS on UNFIXED code
  - **EXPECTED OUTCOME**: Tests PASS (this confirms baseline behavior to preserve)
  - Mark task complete when tests are written, run, and passing on unfixed code
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8_

- [ ] 3. BUG-001 fix — Add `CAPSULE_MOCK_BEDROCK` guard to `BedrockService.invokeCaseReview` and document the env var

  - [ ] 3.1 Add `MOCK_SUMMARY_TWO` and `MOCK_SUMMARY_THREE` constants and mock guard to `src/services/bedrock.service.ts`
    - **File:** `src/services/bedrock.service.ts`
    - Add two module-scope `const` string constants **before** the `BedrockService` class definition — these are the single source of truth for mock fixture JSON used by all E2E scenarios:
      ```typescript
      const MOCK_SUMMARY_TWO: string = JSON.stringify({
        caseId: 'CR-2024-0315',
        facts: [
          { fact: 'An unauthorized transaction appeared on the account on 2024-03-10.', sourceId: 'mat-001' },
          { fact: 'Two support contacts were made (2024-03-12 chat, 2024-03-14 phone); escalation ticket TKT-98821 is open.', sourceId: 'mat-002' },
        ],
        unconfirmed: [
          { fact: 'The exact disputed transaction amount: $247.50', reason: 'Amount not present in the selected materials; payment statement required.' },
        ],
        requested: [
          { materialId: 'mat-003', materialTitle: 'Payment statement', why: 'Required to confirm the exact transaction amount of the disputed charge.' },
        ],
        timestamp: '2024-03-15T10:00:00.000Z',
      });

      const MOCK_SUMMARY_THREE: string = JSON.stringify({
        caseId: 'CR-2024-0315',
        facts: [
          { fact: 'An unauthorized transaction appeared on the account on 2024-03-10.', sourceId: 'mat-001' },
          { fact: 'Two support contacts were made (2024-03-12 chat, 2024-03-14 phone); escalation ticket TKT-98821 is open.', sourceId: 'mat-002' },
          { fact: 'The exact disputed transaction amount: $247.50', sourceId: 'mat-003' },
        ],
        unconfirmed: [],
        requested: [],
        timestamp: '2024-03-15T10:01:00.000Z',
      });
      ```
      These values are structurally identical to `SUMMARY_TWO_MATERIALS` and `SUMMARY_THREE_MATERIALS` in `e2e/fixtures/summary.fixture.ts`.
    - At the **top** of `invokeCaseReview`, before `capturedInput` is constructed, insert this guard block:
      ```typescript
      const isMockEnabled = process.env['CAPSULE_MOCK_BEDROCK'] === 'true';
      if (isMockEnabled) {
        if (onModelInput) {
          onModelInput({ systemPrompt: bounded.systemPrompt, messages: bounded.messages, contextDocs: bounded.contextDocs });
        }
        return bounded.selectedMaterialIds.includes('mat-003') ? MOCK_SUMMARY_THREE : MOCK_SUMMARY_TWO;
      }
      ```
    - Everything below the guard block (the existing `capturedInput` construction, `InvokeModelCommand` dispatch, response parsing, `sanitizeCaseSummary` call) is left unchanged
    - `BedrockService.invoke` (chat path) is NOT modified
    - _Bug_Condition: `isBugCondition_001(X)` where `X.hasMockEnvVar = false AND X.hasCredentials = false`_
    - _Expected_Behavior: when `CAPSULE_MOCK_BEDROCK=true`, return `MOCK_SUMMARY_THREE` if `selectedMaterialIds` includes `"mat-003"`, else `MOCK_SUMMARY_TWO`; fire `onModelInput` if provided; never call `InvokeModelCommand`_
    - _Preservation: `BedrockService.invoke` is untouched; real Bedrock path executes identically when `CAPSULE_MOCK_BEDROCK` is absent and credentials are valid_
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 3.1, 3.2_

  - [ ] 3.2 Add `CAPSULE_MOCK_BEDROCK` block to `.env.example`
    - **File:** `.env.example`
    - Append the following block at the end of the file, after the last existing entry:
      ```
      # Set to "true" to use fixture responses without AWS Bedrock credentials (local dev only).
      # Production deployments MUST leave this unset.
      CAPSULE_MOCK_BEDROCK=true
      ```
    - No other lines in `.env.example` are changed
    - _Requirements: 2.1_

  - [ ] 3.3 Verify bug condition exploration test now passes (BUG-001)
    - **Property 1: Expected Behavior** - `invokeCaseReview` returns fixture JSON with `CAPSULE_MOCK_BEDROCK=true`
    - **IMPORTANT**: Re-run the SAME test from task 1 — do NOT write a new test
    - The test from task 1 encodes the expected behavior for `isBugCondition_001`
    - When this test passes, it confirms that `invokeCaseReview` returns the correct fixture without an AWS call
    - Run BUG-001 bug condition exploration test from step 1
    - **EXPECTED OUTCOME**: Test PASSES (confirms BUG-001 is fixed)
    - _Requirements: 2.1, 2.2, 2.3, 2.4_

  - [ ] 3.4 Verify BUG-001 preservation tests still pass
    - **Property 2: Preservation** - Production Bedrock path and chat path unchanged
    - **IMPORTANT**: Re-run the SAME tests from task 2 — do NOT write new tests
    - Run preservation property tests from step 2 for `BedrockService.invoke` and the real `invokeCaseReview` path
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions on the production Bedrock path or chat path)
    - _Requirements: 3.1, 3.2_

- [ ] 4. BUG-002 fix — Wrap `ThemeProvider` with `StyledEngineProvider injectFirst` in `src/App.tsx`

  - [ ] 4.1 Add `StyledEngineProvider` import and wrap `ThemeProvider` in `src/App.tsx`
    - **File:** `src/App.tsx`
    - **Precondition:** Tasks 3.1 and 3.2 are complete (BUG-001 is fixed)
    - Add import: `import StyledEngineProvider from '@mui/material/StyledEngineProvider';`
    - Replace the `<ThemeProvider>` block inside `<RuntimeAppServer nonce="">` with:
      ```tsx
      <RuntimeAppServer nonce="">
        <StyledEngineProvider injectFirst>
          <ThemeProvider theme={capsuleTheme}>
            <CssBaseline />
            <CapsuleGlobalEffects />
            <RuntimeRouterProvider router={router} />
          </ThemeProvider>
        </StyledEngineProvider>
      </RuntimeAppServer>
      ```
    - No other lines in `App.tsx` are changed; all existing imports, props, and component structure are preserved
    - _Bug_Condition: `isBugCondition_002(X)` where `X.computedBackgroundColor !== 'rgb(255, 186, 102)'`_
    - _Expected_Behavior: `StyledEngineProvider injectFirst` forces MUI component styles to be inserted before existing `<style>` tags in `<head>`, giving the `cta` variant `backgroundColor: '#ffba66'` higher specificity than any `CssBaseline` reset that follows_
    - _Preservation: `ghost` button variant, `Chip` `hot`/`standard` variants, and all existing `theme.test.ts` assertions are unaffected because `StyledEngineProvider` changes injection order only — no theme token values are modified_
    - _Requirements: 2.5, 2.6, 2.7, 3.3, 3.4, 3.5_

  - [ ] 4.2 Add button color assertion to `e2e/tests/theme.test.ts`
    - **File:** `e2e/tests/theme.test.ts`
    - **Precondition:** This file is created by `capsule-e2e-verification` task 8. If the file does not yet exist, complete `capsule-e2e-verification` task 8 first before continuing here.
    - Append the following test **inside** the existing `test.describe('theme visual parity', ...)` block, after the last existing test:
      ```typescript
      test('Run review button has correct accent background color', async ({ page }) => {
        await page.goto('/console');
        await page.waitForLoadState('networkidle');
        const button = page.getByRole('button', { name: 'Run review' });
        await expect(button).toBeVisible();
        const color = await button.evaluate(
          (el) => window.getComputedStyle(el).backgroundColor,
        );
        expect(color, `Expected rgb(255, 186, 102) but got ${color}`).toBe('rgb(255, 186, 102)');
      });
      ```
    - No existing tests in the `describe` block are modified or removed
    - _Requirements: 2.6_

  - [ ] 4.3 Verify bug condition exploration test now passes (BUG-002)
    - **Property 1: Expected Behavior** - "Run review" button renders with `backgroundColor = rgb(255, 186, 102)`
    - **IMPORTANT**: Re-run the SAME test from task 1 — do NOT write a new test
    - Run BUG-002 bug condition exploration test from step 1
    - **EXPECTED OUTCOME**: Test PASSES (confirms BUG-002 is fixed)
    - _Requirements: 2.5, 2.6, 2.7_

  - [ ] 4.4 Verify BUG-002 preservation tests still pass
    - **Property 2: Preservation** - All other theme rules unchanged
    - **IMPORTANT**: Re-run the SAME tests from task 2 — do NOT write new tests
    - Run preservation property tests from step 2 for all non-`cta` theme rules and existing `theme.test.ts` assertions
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions across the theme)
    - _Requirements: 3.3, 3.4, 3.5_

- [ ] 5. BUG-003 fix — Replace `HomePage` body with `<Navigate to="/console" replace />`

  - [ ] 5.1 Replace `src/pages/HomePage.tsx` with redirect-only implementation
    - **File:** `src/pages/HomePage.tsx`
    - Replace the **entire file content** with:
      ```typescript
      /**
       * HomePage — redirects to the Boundary Console.
       *
       * The Console (/console) is the product entry point. The root route / exists
       * only as a navigational alias; it immediately redirects with replace semantics
       * so no history entry is added.
       *
       * @module pages/HomePage
       */
      import { type JSX } from 'react';
      import { Navigate } from 'react-router';

      /** Redirect / → /console with replace semantics (BUG-003 fix). */
      export default function HomePage(): JSX.Element {
        return <Navigate to="/console" replace />;
      }
      ```
    - All MUI imports (`Box`, `Typography`, or any other `@mui/*` imports), inline styles, and existing JSX markup are removed
    - `src/routes.tsx` is NOT modified; the `/` route continues to reference `Component: HomePage` by name
    - _Bug_Condition: `isBugCondition_003(X)` where `X.pathname = '/' AND X.domText CONTAINS 'AI Chat Application'`_
    - _Expected_Behavior: navigating to `/` immediately redirects to `/console` with `replace` semantics; no DOM content is committed at `/`_
    - _Preservation: `/console` renders `ConsolePage` identically; all Lambda handlers in `src/handlers/` are unaffected; `src/routes.tsx` route array is unchanged_
    - _Requirements: 2.8, 2.9, 3.6, 3.7, 3.8_

  - [ ] 5.2 Verify bug condition exploration test now passes (BUG-003)
    - **Property 1: Expected Behavior** - navigating to `/` redirects to `/console` with replace semantics
    - **IMPORTANT**: Re-run the SAME test from task 1 — do NOT write a new test
    - Run BUG-003 bug condition exploration test from step 1
    - **EXPECTED OUTCOME**: Test PASSES (confirms BUG-003 is fixed)
    - _Requirements: 2.8, 2.9_

  - [ ] 5.3 Verify BUG-003 preservation tests still pass
    - **Property 2: Preservation** - `/console` route and Lambda handlers unchanged
    - **IMPORTANT**: Re-run the SAME tests from task 2 — do NOT write new tests
    - Run preservation property tests from step 2 for `/console` rendering and `src/handlers/` behavior
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions on the console route or server-side handlers)
    - _Requirements: 3.6, 3.7, 3.8_

- [ ] 6. Delivery gate — all bugs fixed, all E2E tests pass
  - **Preconditions:**
    - Tasks 3–5 of this spec are complete (BUG-001, BUG-002, BUG-003 implemented and locally verified)
    - All `capsule-e2e-verification` test files exist: tasks 5–10 of that spec must be complete, producing `e2e/tests/console.render.test.ts`, `e2e/tests/boundary.test.ts`, `e2e/tests/scenario.test.ts`, `e2e/tests/theme.test.ts`, and `e2e/tests/homepage.test.ts`
  - Run: `CAPSULE_MOCK_BEDROCK=true npm run test:e2e`
  - **EXPECTED OUTCOME**: `playwright test` exits 0. All five test files pass:
    - `e2e/tests/console.render.test.ts`
    - `e2e/tests/boundary.test.ts`
    - `e2e/tests/scenario.test.ts`
    - `e2e/tests/theme.test.ts` (including the new button color assertion from task 4.2)
    - `e2e/tests/homepage.test.ts`
  - **If any test fails:** Identify the failing assertion, trace it to the bug condition (`isBugCondition_001`, `isBugCondition_002`, or `isBugCondition_003`), fix the root cause in the appropriate file, and re-run. Do NOT mark this task complete until exit 0.
  - _Requirements: BUG-001 AC 2.1–2.4, BUG-002 AC 2.5–2.7, BUG-003 AC 2.8–2.9, capsule-e2e-verification Req 1.1–1.4_

## Notes

- Dependency order is enforced: tasks 1 and 2 (exploration + preservation tests) run on unfixed code before any implementation task begins.
- Task 4.2 (`theme.test.ts` button color assertion) depends on `capsule-e2e-verification` task 8 creating the file first.
- Task 6 (delivery gate) depends on all `capsule-e2e-verification` tasks 5–10 being complete; do not run it until all five E2E test files exist.
- `CAPSULE_MOCK_BEDROCK=true` must be set for all E2E runs in this spec; production deployments must leave the variable unset.
