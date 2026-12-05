# Bugfix Requirements Document

## Introduction

This document is the single defect registry for the `capsule-production-defects` spec. It is referenced by the `capsule-e2e-verification` spec as the authoritative list of production defects found by the Playwright E2E suite (`npm run test:e2e`). Defects are numbered BUG-001 through BUG-003. The application is considered production-grade when all three defects are fixed and `npm run test:e2e` exits 0.

The relationship between specs:
- `capsule-e2e-verification` runs the E2E suite and declares acceptance criteria.
- `capsule-production-defects` (this document) records each defect found and the conditions that must hold after fixing.

---

## Bug Analysis

### Current Behavior (Defect)

#### BUG-001 — POST /cases/review returns 500 without AWS credentials in dev mode

**Location:** `src/services/bedrock.service.ts` — `BedrockService.invokeCaseReview`

1.1 WHEN `invokeCaseReview` is called AND no Bedrock credentials are configured AND the environment variable `CAPSULE_MOCK_BEDROCK` is not set THEN the system throws `CredentialsProviderError` from the AWS SDK.

1.2 WHEN `CredentialsProviderError` is thrown inside `invokeCaseReview` THEN the system returns HTTP 500 to the caller.

1.3 WHEN HTTP 500 is returned for POST /cases/review in a local development environment THEN the system makes the full "Run review" scenario impossible to execute locally.

#### BUG-002 — "Run review" button renders with incorrect background color

**Location:** `src/components/case/CaseReviewPanel.tsx`, `src/theme/capsule.theme.ts`, `src/App.tsx`

1.4 WHEN the `/console` page is loaded in a Chromium browser THEN the system computes a `backgroundColor` for the "Run review" button that is NOT `rgb(255, 186, 102)`.

1.5 WHEN the MUI theme declares the `cta` button variant with `backgroundColor: '#ffba66'` THEN the system does not guarantee that the computed style matches at runtime due to MUI style injection order or `CssBaseline` overriding the variant style.

1.6 WHEN no Playwright assertion verifies the "Run review" button color at runtime THEN the system provides no CI signal when the color regression occurs.

#### BUG-003 — `/` route renders scaffolding copy

**Location:** `src/pages/HomePage.tsx`

1.7 WHEN a browser navigates to `page.pathname = "/"` THEN the system renders `HomePage.tsx` containing the `@template: ai` scaffolding content, including the heading "AI Chat Application", an "API Endpoint" section, a `POST /chat` code example, and build instructions.

1.8 WHEN the DOM at `/` contains the text "AI Chat Application" THEN the system exposes unintended scaffolding copy to end users.

---

### Expected Behavior (Correct)

#### BUG-001 — Mock fixture path in invokeCaseReview

2.1 WHEN `invokeCaseReview` is called AND `CAPSULE_MOCK_BEDROCK=true` is set AND `selectedMaterialIds` contains `"mat-003"` THEN the system SHALL return a deterministic three-material fixture response with Fact X (`"The exact disputed transaction amount: $247.50"`) in `facts[]` with `sourceId: "mat-003"` and an empty `unconfirmed[]`, without making any AWS SDK call.

2.2 WHEN `invokeCaseReview` is called AND `CAPSULE_MOCK_BEDROCK=true` is set AND `selectedMaterialIds` does NOT contain `"mat-003"` THEN the system SHALL return a deterministic two-material fixture response with Fact X in `unconfirmed[]` and `"mat-003"` in `requested[]`, without making any AWS SDK call.

2.3 WHEN `invokeCaseReview` is called AND `CAPSULE_MOCK_BEDROCK=true` is set THEN the system SHALL invoke `sanitizeCaseSummary` on the mock fixture output before returning (P2 enforcement preserved).

2.4 WHEN `invokeCaseReview` is called AND `CAPSULE_MOCK_BEDROCK=true` is set AND an `onModelInput` interceptor is provided THEN the system SHALL fire the interceptor with the captured boundary input before returning the fixture.

#### BUG-002 — Correct computed button color

2.5 WHEN the `/console` page is loaded AND the "Run review" button is present in the DOM THEN the system SHALL render the button with computed `backgroundColor` equal to `rgb(255, 186, 102)`.

2.6 WHEN the Playwright theme test suite runs THEN the system SHALL pass an assertion that queries the computed `backgroundColor` of the "Run review" button and asserts it equals `rgb(255, 186, 102)`.

2.7 WHEN any runtime style injection issue (MUI `StyledEngineProvider` order, `CssBaseline` override, or similar) causes the color to deviate THEN the system SHALL be corrected at the injection root so the computed style matches the theme declaration.

#### BUG-003 — Redirect at `/`

2.8 WHEN a browser navigates to `page.pathname = "/"` THEN the system SHALL immediately redirect to `/console` using `<Navigate to="/console" replace />` from `react-router`, with no visual content rendered at `/`.

2.9 WHEN the redirect at `/` is in effect THEN the system SHALL NOT add a new entry to the browser history stack (`replace` semantics).

---

### Unchanged Behavior (Regression Prevention)

#### BUG-001 — Production and chat paths

3.1 WHEN `invokeCaseReview` is called AND `CAPSULE_MOCK_BEDROCK` is NOT set AND valid AWS credentials are present THEN the system SHALL CONTINUE TO invoke the AWS Bedrock API and return the real model response unchanged.

3.2 WHEN `BedrockService.invoke` (the chat path) is called under any environment configuration THEN the system SHALL CONTINUE TO behave identically to its pre-fix behavior; the mock branching in `invokeCaseReview` SHALL NOT affect the `invoke` method.

#### BUG-002 — Other theme rules

3.3 WHEN the `ghost` button variant is rendered on any page THEN the system SHALL CONTINUE TO apply its declared theme styles without change.

3.4 WHEN any Chip component with the `hot` or `standard` variant is rendered THEN the system SHALL CONTINUE TO apply its declared theme styles without change.

3.5 WHEN the existing theme parity tests in `e2e/tests/theme.test.ts` run (background color, accent dot, monospace font, perspective transform) THEN the system SHALL CONTINUE TO pass those assertions.

#### BUG-003 — Console route and Lambda handlers

3.6 WHEN a browser navigates to `/console` THEN the system SHALL CONTINUE TO render `ConsolePage` without change.

3.7 WHEN any Lambda handler in `src/handlers/` processes a request THEN the system SHALL CONTINUE TO behave identically; the route change affects only the browser-rendered component at `/`.

3.8 WHEN the route definition in `src/routes.tsx` is inspected THEN the system SHALL CONTINUE TO declare the same route paths (`/` and `/console`) with no structural change to the routes array; only the `Component` assigned to the `/` child route changes.

---

## Formal Specification

### Bug Condition Functions

```pascal
// BUG-001 — Credential gap in mock-unguarded invokeCaseReview
FUNCTION isBugCondition_001(X)
  INPUT: X of type InvokeCaseReviewCallContext
    // X.hasMockEnvVar   : boolean — CAPSULE_MOCK_BEDROCK is set to "true"
    // X.hasCredentials  : boolean — valid AWS credentials are resolvable
  OUTPUT: boolean
  RETURN NOT X.hasMockEnvVar AND NOT X.hasCredentials
END FUNCTION

// BUG-002 — Wrong computed button color at runtime
FUNCTION isBugCondition_002(X)
  INPUT: X of type ButtonRenderContext
    // X.computedBackgroundColor : string — window.getComputedStyle(button).backgroundColor
  OUTPUT: boolean
  RETURN X.computedBackgroundColor <> 'rgb(255, 186, 102)'
END FUNCTION

// BUG-003 — Scaffolding copy visible at /
FUNCTION isBugCondition_003(X)
  INPUT: X of type RouteRenderContext
    // X.pathname   : string
    // X.domText    : string — full text content of rendered DOM
  OUTPUT: boolean
  RETURN X.pathname = '/' AND X.domText CONTAINS 'AI Chat Application'
END FUNCTION
```

### Fix-Checking Properties

```pascal
// Property BUG-001-FIX: Mock path returns correct fixture without AWS call
FOR ALL X WHERE isBugCondition_001(X) AND X.hasMockEnvVar DO
  result ← invokeCaseReview'(X)
  ASSERT result IS_NOT_ERROR
  ASSERT no_aws_sdk_call_made(result)
  IF 'mat-003' IN X.selectedMaterialIds THEN
    ASSERT result.facts CONTAINS_FACT_WITH sourceId = 'mat-003'
      AND text CONTAINS 'The exact disputed transaction amount: $247.50'
    ASSERT result.unconfirmed = []
  ELSE
    ASSERT result.unconfirmed CONTAINS_FACT
      text CONTAINS 'The exact disputed transaction amount: $247.50'
    ASSERT result.requested CONTAINS materialId = 'mat-003'
  END IF
  ASSERT sanitizeCaseSummary_was_applied(result)
END FOR

// Property BUG-002-FIX: Run review button has correct computed color
FOR ALL X WHERE isBugCondition_002(X) DO
  page ← renderPage'('/console')
  button ← page.querySelector('button with accessible name "Run review"')
  computedColor ← window.getComputedStyle(button).backgroundColor
  ASSERT computedColor = 'rgb(255, 186, 102)'
END FOR

// Property BUG-003-FIX: / route redirects to /console
FOR ALL X WHERE isBugCondition_003(X) DO
  finalPathname ← navigate'('/')
  ASSERT finalPathname = '/console'
  ASSERT history_entry_replaced(navigation)
  ASSERT dom_does_NOT_contain('AI Chat Application')
END FOR
```

### Preservation Properties

```pascal
// Preservation BUG-001: Production path unchanged
FOR ALL X WHERE NOT isBugCondition_001(X) AND X.hasCredentials AND NOT X.hasMockEnvVar DO
  ASSERT invokeCaseReview(X) = invokeCaseReview'(X)
END FOR

// Preservation BUG-001: chat invoke path unaffected
FOR ALL X OF TYPE InvokeCallContext DO
  ASSERT BedrockService.invoke(X) = BedrockService.invoke'(X)
END FOR

// Preservation BUG-002: All other theme rules unchanged
FOR ALL themeRule WHERE themeRule.target <> 'cta button backgroundColor' DO
  ASSERT computedStyle(themeRule) = computedStyle'(themeRule)
END FOR

// Preservation BUG-003: /console route unchanged
FOR ALL X WHERE X.pathname = '/console' DO
  ASSERT render(X) = render'(X)
END FOR
```

---

## Glossary

| Term | Definition |
|---|---|
| **BUG-001** | `POST /cases/review` returns HTTP 500 when no AWS credentials are configured and `CAPSULE_MOCK_BEDROCK` is not set, making local development impossible. |
| **BUG-002** | The "Run review" button renders with a computed `backgroundColor` other than `rgb(255, 186, 102)` due to MUI style injection order or a missing runtime assertion. |
| **BUG-003** | The `/` route renders `@template: ai` scaffolding copy ("AI Chat Application") instead of redirecting to `/console`. |
| **CAPSULE_MOCK_BEDROCK** | Environment variable (`"true"` / unset). When set to `"true"`, `invokeCaseReview` returns a deterministic fixture response without calling the AWS Bedrock API. Has no effect on the `invoke` (chat) path. |
| **Demo Material Set** | The three fixed materials used in the bounded case review scenario: `mat-001` (Customer claim statement), `mat-002` (Support correspondence), `mat-003` (Payment statement). Their content and IDs are defined in `src/fixtures/demo-materials.ts`. |
| **Fact X** | The canonical acceptance-testing string `"The exact disputed transaction amount: $247.50"`, which appears exclusively in `mat-003`. When `mat-003` is selected, Fact X must appear in `facts[]` with `sourceId: "mat-003"`. When `mat-003` is not selected, Fact X must appear in `unconfirmed[]` and `mat-003` must appear in `requested[]`. |
