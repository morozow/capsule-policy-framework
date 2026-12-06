# capsule-production-defects Bugfix Design

## Overview

Three targeted fixes, each in the minimum file set, delivered as a single cycle:

- **BUG-001** — Guards `invokeCaseReview` with a `CAPSULE_MOCK_BEDROCK` environment variable check that returns a deterministic fixture JSON string before any AWS SDK call is constructed, unblocking local development without credentials.
- **BUG-002** — Wraps the MUI `ThemeProvider` with `StyledEngineProvider injectFirst` in `App.tsx`, correcting the CSS injection order so the `cta` button variant's `backgroundColor` wins over `CssBaseline`, and adds a Playwright assertion to lock the computed color in CI.
- **BUG-003** — Replaces the `HomePage` component body with `<Navigate to="/console" replace />`, eliminating the scaffolding copy and ensuring the `/` route redirects immediately without adding a history entry.

No new abstractions, no new service classes, no routes changes. Each fix is isolated to the boundary stated below.

---

## Glossary

| Term | Definition |
|---|---|
| **Bug_Condition (C)** | The condition that identifies a buggy input — defined per-bug as `isBugCondition_001`, `isBugCondition_002`, `isBugCondition_003` from `bugfix.md`. |
| **Property (P)** | The correct behavior that must hold for every input where the bug condition is true. |
| **Preservation** | Behaviors that must be bit-identical before and after the fix for all inputs where the bug condition is false. |
| **Fact X** | The canonical string `"The exact disputed transaction amount: $247.50"`, present only in `mat-003`. Used as the discriminating assertion in BUG-001 fixture selection. |
| **MOCK_SUMMARY_TWO** | Module-scoped `string` constant in `bedrock.service.ts` — the JSON serialization of `SUMMARY_TWO_MATERIALS` from `e2e/fixtures/summary.fixture.ts`. Returned when `mat-003` is absent from `selectedMaterialIds`. |
| **MOCK_SUMMARY_THREE** | Module-scoped `string` constant in `bedrock.service.ts` — the JSON serialization of `SUMMARY_THREE_MATERIALS` from `e2e/fixtures/summary.fixture.ts`. Returned when `mat-003` is present. |
| **invokeCaseReview** | Method on `BedrockService` in `src/services/bedrock.service.ts` responsible for case-review model invocation. The `invoke` method (chat path) is a sibling and is not touched. |
| **StyledEngineProvider injectFirst** | MUI utility that forces MUI component styles to be inserted after the `<style>` tags already in `<head>`, giving them higher specificity than `CssBaseline` reset rules. |
| **isBugCondition_001 / 002 / 003** | Formal pseudocode functions defined in `bugfix.md §Formal Specification`. Reproduced in this document only as references; the canonical definition lives in `bugfix.md`. |

---

## Bug Details

### BUG-001 — Credential gap in `invokeCaseReview`

#### Bug Condition

The bug manifests when `invokeCaseReview` is called in an environment that has neither valid AWS credentials nor `CAPSULE_MOCK_BEDROCK=true`. The AWS SDK raises `CredentialsProviderError` before the model is reached, propagating as HTTP 500.

**Formal Specification:**
```
FUNCTION isBugCondition_001(X)
  INPUT: X of type InvokeCaseReviewCallContext
    // X.hasMockEnvVar  : boolean — CAPSULE_MOCK_BEDROCK === "true"
    // X.hasCredentials : boolean — valid AWS credentials are resolvable
  OUTPUT: boolean
  RETURN NOT X.hasMockEnvVar AND NOT X.hasCredentials
END FUNCTION
```

#### Examples

- Developer runs `npm run dev` on a machine with no AWS profile → POST /cases/review returns 500. **Bug.**
- CI pipeline with `CAPSULE_MOCK_BEDROCK=true` and `selectedMaterialIds: ["mat-001","mat-002"]` → returns `MOCK_SUMMARY_TWO` JSON without touching AWS. **Fixed.**
- CI pipeline with `CAPSULE_MOCK_BEDROCK=true` and `selectedMaterialIds: ["mat-001","mat-002","mat-003"]` → returns `MOCK_SUMMARY_THREE` JSON. **Fixed.**
- Production with valid AWS credentials and `CAPSULE_MOCK_BEDROCK` unset → continues to call Bedrock normally. **Preserved.**

---

### BUG-002 — Wrong computed background color on "Run review" button

#### Bug Condition

The MUI theme declares `cta` variant `backgroundColor: '#ffba66'`. At runtime the computed value is not `rgb(255, 186, 102)` because `CssBaseline` reset rules inject after MUI component styles when `StyledEngineProvider injectFirst` is absent, overriding the variant declaration.

**Formal Specification:**
```
FUNCTION isBugCondition_002(X)
  INPUT: X of type ButtonRenderContext
    // X.computedBackgroundColor : string
  OUTPUT: boolean
  RETURN X.computedBackgroundColor <> 'rgb(255, 186, 102)'
END FUNCTION
```

#### Examples

- `/console` loaded without `StyledEngineProvider injectFirst` → button `backgroundColor` is not `rgb(255, 186, 102)`. **Bug.**
- `/console` loaded with `StyledEngineProvider injectFirst` applied → button `backgroundColor` equals `rgb(255, 186, 102)`. **Fixed.**
- `ghost` variant button on the same page → style unchanged by this fix. **Preserved.**

---

### BUG-003 — Scaffolding copy visible at `/`

#### Bug Condition

`HomePage.tsx` renders MUI Box and Typography nodes containing the `@template: ai` scaffolding content. Any browser navigation to `/` sees this content instead of being redirected.

**Formal Specification:**
```
FUNCTION isBugCondition_003(X)
  INPUT: X of type RouteRenderContext
    // X.pathname : string
    // X.domText  : string
  OUTPUT: boolean
  RETURN X.pathname = '/' AND X.domText CONTAINS 'AI Chat Application'
END FUNCTION
```

**Note on current state:** The current `HomePage.tsx` does not contain the string "AI Chat Application" (it shows "Capsule Policy Framework"), but it still renders unintended scaffolding copy and does not redirect. The fix eliminates all rendering at `/` regardless of the exact copy present.

#### Examples

- Browser navigates to `/` → renders Box/Typography stub content; URL stays at `/`. **Bug.**
- Browser navigates to `/` with fix applied → URL immediately becomes `/console`; no DOM content at `/` is committed. **Fixed.**
- Browser navigates to `/console` directly → `ConsolePage` renders unchanged. **Preserved.**

---

## Expected Behavior

### BUG-001 — Preservation Requirements

**Unchanged Behaviors:**
- `BedrockService.invoke` (chat path) is never modified; its behavior is identical before and after.
- When `CAPSULE_MOCK_BEDROCK` is absent and valid AWS credentials exist, `invokeCaseReview` calls `InvokeModelCommand` and parses the real response exactly as before.
- The `onModelInput` interceptor fires with the captured boundary input regardless of mock or real path (see Fix Implementation for mock-path interceptor placement).

**Scope:** Only the early-return branch added at the top of `invokeCaseReview` is new. Everything below that guard is unchanged.

### BUG-002 — Preservation Requirements

**Unchanged Behaviors:**
- `ghost` button variant styles continue to apply correctly.
- `Chip` components with `hot` and `standard` variants continue to apply their declared styles.
- Existing `theme.test.ts` assertions (background color, accent dot, monospace font, perspective transform) continue to pass.

**Scope:** `StyledEngineProvider injectFirst` adjusts the global CSS injection order. It does not change any theme token values; all existing style declarations remain.

### BUG-003 — Preservation Requirements

**Unchanged Behaviors:**
- `src/routes.tsx` route array is not modified; the `/` route still maps to `Component: HomePage` and `/console` still maps to `ConsolePage`.
- All Lambda handlers in `src/handlers/` are unaffected.
- `/console` renders `ConsolePage` exactly as before.

**Scope:** Only the JSX body of `HomePage.tsx` changes. The route configuration, component name, and file path remain.

---

## Hypothesized Root Cause

### BUG-001

1. **Missing environment guard**: `invokeCaseReview` unconditionally constructs `capturedInput` and dispatches `InvokeModelCommand`. There is no branch to intercept the call before AWS SDK credential resolution begins.
2. **No fixture path**: The two deterministic fixture objects exist in `e2e/fixtures/summary.fixture.ts` but are never imported into the service layer; there is no mechanism to return them without an AWS call.

### BUG-002

1. **Absent `StyledEngineProvider injectFirst`**: `App.tsx` renders `ThemeProvider` directly inside `RuntimeAppServer`. Without `injectFirst`, MUI inserts component styles before `CssBaseline` in the document `<head>`. The cascade order means `CssBaseline` button resets land after the `cta` variant declaration, overriding it.
2. **No runtime CI assertion**: `theme.test.ts` does not assert the button's computed `backgroundColor`, so the regression is invisible to CI.

### BUG-003

1. **Component renders content instead of redirecting**: `HomePage` renders MUI markup. Because the route definition in `routes.tsx` assigns this component to `path: '/'`, there is no server-side or client-side redirect in place.

---

## Correctness Properties

Property 1: Bug Condition — Mock fixture returned without AWS call (BUG-001)

_For any_ call to `invokeCaseReview` where `CAPSULE_MOCK_BEDROCK === "true"`, the fixed method SHALL return the correct fixture JSON string without constructing or dispatching an `InvokeModelCommand`: `MOCK_SUMMARY_THREE` when `selectedMaterialIds` includes `"mat-003"`, `MOCK_SUMMARY_TWO` otherwise. The `onModelInput` interceptor SHALL fire if provided. The returned string SHALL be parseable by `sanitizeCaseSummary` without error.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4**

Property 2: Preservation — Real Bedrock path and chat path unchanged (BUG-001)

_For any_ call to `invokeCaseReview` where `CAPSULE_MOCK_BEDROCK` is absent and valid AWS credentials are present, the fixed method SHALL behave identically to the original. _For any_ call to `BedrockService.invoke`, the fixed service SHALL behave identically to the original regardless of environment configuration.

**Validates: Requirements 3.1, 3.2**

Property 3: Bug Condition — Correct computed button color at runtime (BUG-002)

_For any_ page load of `/console` with the fix applied, the "Run review" button SHALL have computed `backgroundColor` equal to `rgb(255, 186, 102)` as returned by `window.getComputedStyle(button).backgroundColor`.

**Validates: Requirements 2.5, 2.6, 2.7**

Property 4: Preservation — All other theme rules unchanged (BUG-002)

_For any_ themed element other than the `cta` button variant's `backgroundColor`, the fixed application SHALL produce the same computed styles as the original. All existing `theme.test.ts` assertions SHALL continue to pass.

**Validates: Requirements 3.3, 3.4, 3.5**

Property 5: Bug Condition — `/` redirects to `/console` with replace semantics (BUG-003)

_For any_ browser navigation to `pathname = "/"`, the fixed application SHALL complete with `pathname = "/console"`, SHALL NOT render any DOM content at `/`, and SHALL NOT add a new browser history entry (`replace` semantics).

**Validates: Requirements 2.8, 2.9**

Property 6: Preservation — `/console` route and handlers unchanged (BUG-003)

_For any_ navigation to `/console` or any Lambda handler invocation in `src/handlers/`, the fixed application SHALL produce identical behavior to the original.

**Validates: Requirements 3.6, 3.7, 3.8**

---

## Fix Implementation

### BUG-001

**File:** `src/services/bedrock.service.ts`

**Two module-scope string constants** (placed above the `BedrockService` class, typed as `string`):

```typescript
/**
 * Deterministic mock response for a two-material review (mat-001 + mat-002).
 * Matches SUMMARY_TWO_MATERIALS from e2e/fixtures/summary.fixture.ts exactly.
 * Returned by invokeCaseReview when CAPSULE_MOCK_BEDROCK=true and mat-003
 * is NOT in selectedMaterialIds.
 */
const MOCK_SUMMARY_TWO: string = JSON.stringify({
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
});

/**
 * Deterministic mock response for a three-material review (mat-001 + mat-002 + mat-003).
 * Matches SUMMARY_THREE_MATERIALS from e2e/fixtures/summary.fixture.ts exactly.
 * Returned by invokeCaseReview when CAPSULE_MOCK_BEDROCK=true and mat-003
 * IS in selectedMaterialIds.
 */
const MOCK_SUMMARY_THREE: string = JSON.stringify({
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
});
```

**Mock guard** — added at the top of `invokeCaseReview`, before `capturedInput` is constructed:

```typescript
async invokeCaseReview(params: CaseReviewInvokeParams): Promise<string> {
  const { bounded, onModelInput } = params;

  // BUG-001 fix: return fixture response without calling AWS SDK
  // when CAPSULE_MOCK_BEDROCK=true (local dev / CI without credentials).
  const isMockEnabled = process.env['CAPSULE_MOCK_BEDROCK'] === 'true';
  if (isMockEnabled) {
    const useMat003 = bounded.selectedMaterialIds.includes('mat-003');
    if (onModelInput) {
      onModelInput({
        systemPrompt: bounded.systemPrompt,
        messages: bounded.messages,
        contextDocs: bounded.contextDocs,
      });
    }
    return useMat003 ? MOCK_SUMMARY_THREE : MOCK_SUMMARY_TWO;
  }

  // Existing code from here — no changes below this guard.
  const capturedInput: CapturedModelInput = { ... };
  ...
}
```

**File:** `.env.example`

Add after the `BEDROCK_MODEL_ID` block:

```
# -----------------------------------------------------------------------------
# Local Development — Mock Mode
# -----------------------------------------------------------------------------

# Set to "true" to use fixture responses without AWS Bedrock credentials (local dev only).
# When enabled, invokeCaseReview returns deterministic fixture JSON; invoke (chat) is unaffected.
# NEVER set to "true" in production.
# CAPSULE_MOCK_BEDROCK=true
```

---

### BUG-002

**File:** `src/App.tsx`

**Import addition:**
```typescript
import StyledEngineProvider from '@mui/material/StyledEngineProvider';
```

**New layer order** (changed lines only — everything else identical):
```tsx
const App: React.FC<AppProps> = ({ router }) => {
  return (
    <RuntimeAppServer nonce="">
      <StyledEngineProvider injectFirst>
        <ThemeProvider theme={capsuleTheme}>
          <CssBaseline />
          <CapsuleGlobalEffects />
          <RuntimeRouterProvider router={router} />
        </ThemeProvider>
      </StyledEngineProvider>
    </RuntimeAppServer>
  );
};
```

`StyledEngineProvider injectFirst` instructs MUI to inject component styles at the top of `<head>` (before any existing `<style>` tags), not after them. This ensures the `cta` variant `backgroundColor: '#ffba66'` has higher specificity than the `CssBaseline` button reset that follows.

**File:** `e2e/tests/theme.test.ts`

Add inside the `test.describe('theme visual parity', ...)` block, after the existing four tests:

```typescript
test('Run review button has correct accent background color', async ({ page }) => {
  const button = page.getByRole('button', { name: 'Run review' });
  await expect(button).toBeVisible();
  const color = await button.evaluate(
    (el) => window.getComputedStyle(el).backgroundColor,
  );
  expect(color, `Expected rgb(255, 186, 102) but got ${color}`).toBe('rgb(255, 186, 102)');
});
```

The `page.goto('/console')` and `waitForLoadState('networkidle')` from `test.beforeEach` already run before this test; no additional navigation needed.

---

### BUG-003

**File:** `src/pages/HomePage.tsx`

Replace entire file content with:

```typescript
/**
 * HomePage — route `/`.
 *
 * Immediately redirects to the Boundary Console at `/console`.
 * `replace` prevents a spurious `/` entry in the browser history stack.
 *
 * @module pages/HomePage
 */

import { type JSX } from 'react';
import { Navigate } from 'react-router';

export default function HomePage(): JSX.Element {
  return <Navigate to="/console" replace />;
}
```

All MUI imports (`Box`, `Typography`) and all JSX markup are removed — they are unreachable after this change.

---

## Files Changed

| File | Bug | Change type |
|---|---|---|
| `src/services/bedrock.service.ts` | BUG-001 | Add two module-scope string constants; add mock guard at top of `invokeCaseReview` |
| `.env.example` | BUG-001 | Add `CAPSULE_MOCK_BEDROCK` comment block |
| `src/App.tsx` | BUG-002 | Add `StyledEngineProvider` import; wrap `ThemeProvider` with `<StyledEngineProvider injectFirst>` |
| `e2e/tests/theme.test.ts` | BUG-002 | Add `'Run review button has correct accent background color'` test |
| `src/pages/HomePage.tsx` | BUG-003 | Replace component body with `<Navigate to="/console" replace />` |

No other files are modified.

---

## Testing Strategy

### Validation Approach

The testing strategy follows the bug condition methodology in two phases per bug: first surface the defect on unfixed code, then verify the fix and confirm preservation. All three bugs are verified in a single `npm run test:e2e` run; exit 0 is the delivery criterion.

### BUG-001 — Exploratory Bug Condition Checking

**Goal:** Confirm that `invokeCaseReview` throws `CredentialsProviderError` without AWS credentials and without the mock guard, surfacing the HTTP 500 path.

**Test Cases:**
1. **No credentials, no mock flag**: Call `POST /cases/review` with `CAPSULE_MOCK_BEDROCK` unset and no AWS env vars → assert HTTP 500. (Fails on unfixed code as expected.)
2. **Mock flag set, two materials**: Set `CAPSULE_MOCK_BEDROCK=true`, submit `selectedMaterialIds: ["mat-001","mat-002"]` → assert HTTP 200 and Fact X in `unconfirmed[]` with `requested[0].materialId === "mat-003"`. (Passes only on fixed code.)
3. **Mock flag set, three materials**: Set `CAPSULE_MOCK_BEDROCK=true`, submit `selectedMaterialIds: ["mat-001","mat-002","mat-003"]` → assert HTTP 200, Fact X in `facts[]` with `sourceId: "mat-003"`, empty `unconfirmed[]`. (Passes only on fixed code.)

**Expected Counterexample on unfixed code:** AWS SDK raises `CredentialsProviderError` → handler catches and returns 500.

### BUG-001 — Fix Checking

```
FOR ALL X WHERE isBugCondition_001(X) AND X.hasMockEnvVar DO
  result ← invokeCaseReview'(X)
  ASSERT result IS_NOT_ERROR
  ASSERT no_aws_sdk_call_made
  IF 'mat-003' IN X.selectedMaterialIds THEN
    ASSERT result.facts CONTAINS sourceId='mat-003' AND text CONTAINS 'The exact disputed transaction amount: $247.50'
    ASSERT result.unconfirmed = []
  ELSE
    ASSERT result.unconfirmed[0].fact CONTAINS 'The exact disputed transaction amount: $247.50'
    ASSERT result.requested[0].materialId = 'mat-003'
  END IF
END FOR
```

### BUG-001 — Preservation Checking

```
FOR ALL X WHERE NOT isBugCondition_001(X) AND X.hasCredentials AND NOT X.hasMockEnvVar DO
  ASSERT invokeCaseReview(X) = invokeCaseReview'(X)
END FOR

FOR ALL X OF TYPE InvokeCallContext DO
  ASSERT BedrockService.invoke(X) = BedrockService.invoke'(X)
END FOR
```

---

### BUG-002 — Exploratory Bug Condition Checking

**Goal:** Confirm that the button color is wrong before the `StyledEngineProvider` fix is applied.

**Test Cases:**
1. **Color check on unfixed code**: Load `/console`, query computed `backgroundColor` of "Run review" button → assert it is NOT `rgb(255, 186, 102)`. (Passes on unfixed code, demonstrating the bug.)
2. **Color check on fixed code**: Same query → assert equals `rgb(255, 186, 102)`. (Passes only on fixed code.)

**Expected Counterexample on unfixed code:** `backgroundColor` is some other value (e.g., `rgba(0,0,0,0)` or the MUI default) due to injection-order override.

### BUG-002 — Fix Checking

```
FOR ALL X WHERE isBugCondition_002(X) DO
  page ← renderPage'('/console')
  button ← page.getByRole('button', { name: 'Run review' })
  computedColor ← window.getComputedStyle(button).backgroundColor
  ASSERT computedColor = 'rgb(255, 186, 102)'
END FOR
```

### BUG-002 — Preservation Checking

```
FOR ALL themeRule WHERE themeRule.target <> 'cta button backgroundColor' DO
  ASSERT computedStyle(themeRule) = computedStyle'(themeRule)
END FOR
```

Covered by the four existing `theme.test.ts` assertions (background color `rgb(10,12,16)`, accent dot `rgb(255,186,102)`, monospace font, perspective transform).

---

### BUG-003 — Exploratory Bug Condition Checking

**Goal:** Confirm that `/` renders content (or the stub copy) on unfixed code instead of redirecting.

**Test Cases:**
1. **Route renders content**: Navigate to `/` → assert `page.url()` stays at `/` (no redirect) and DOM contains visible content. (Passes on unfixed code.)
2. **Redirect on fixed code**: Navigate to `/` → assert `page.url()` ends with `/console`. (Passes only on fixed code.)
3. **No DOM content at `/`**: After redirect, assert no content is rendered at the original `/` URL. (Passes only on fixed code.)

**Expected Counterexample on unfixed code:** `page.url()` does not change to `/console` after navigating to `/`.

### BUG-003 — Fix Checking

```
FOR ALL X WHERE isBugCondition_003(X) DO
  finalUrl ← navigate'('/')
  ASSERT finalUrl ENDS_WITH '/console'
  ASSERT history_entry_replaced
  ASSERT dom_does_NOT_contain('AI Chat Application')
END FOR
```

### BUG-003 — Preservation Checking

```
FOR ALL X WHERE X.pathname = '/console' DO
  ASSERT render(X) = render'(X)
END FOR
```

---

### Unit Tests

- **BUG-001**: Unit test `invokeCaseReview` with `CAPSULE_MOCK_BEDROCK=true` using a jest spy on `InvokeModelCommand` — assert the spy is never called, assert returned string parses to the correct fixture shape.
- **BUG-002**: No unit tests applicable — the injection order is a browser-rendered CSS concern, verified by Playwright.
- **BUG-003**: Unit test `HomePage` with react-router test utilities — assert `<Navigate to="/console" replace />` is rendered.

### Property-Based Tests

- **BUG-001**: Generate random `selectedMaterialIds` arrays; for each, assert that with `CAPSULE_MOCK_BEDROCK=true` the returned JSON either contains Fact X in `facts[]` with `sourceId: "mat-003"` (when `"mat-003"` is in the array) or in `unconfirmed[]` with `"mat-003"` in `requested[]` (otherwise). Assert AWS SDK is never called.
- **BUG-002**: Generate random page load states and assert the button color assertion holds across network conditions (covered by the Playwright `networkidle` wait in `beforeEach`).
- **BUG-003**: No property-based tests applicable — the redirect is a deterministic single-state transition.

### Integration Tests (Playwright E2E)

- `e2e/tests/scenario.test.ts` — exercises the full "Run review" flow with `CAPSULE_MOCK_BEDROCK=true`; passes when BUG-001 is fixed.
- `e2e/tests/theme.test.ts` — the new assertion `'Run review button has correct accent background color'` plus existing four assertions; all five pass when BUG-002 is fixed.
- `e2e/tests/boundary.test.ts` or a new `homepage.test.ts` — asserts `page.url()` ends with `/console` after navigating to `/` and that "AI Chat Application" is absent; passes when BUG-003 is fixed.
