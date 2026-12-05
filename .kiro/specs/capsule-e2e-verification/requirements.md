# Requirements Document

## Introduction

Capsule E2E Verification — автоматизированный набор проверок, который подтверждает доставку фичи через запуск реального браузера против живого dev-сервера. Он закрывает разрыв между «код написан» и «фича работает»: проверка запускается автоматически, читает результат CI-совместимо и выдаёт ошибку с диффом/скриншотом при неудаче.

Набор охватывает два связанных модуля: `capsule-bounded-case-review` (Lambda-хендлер `POST /cases/review`) и `capsule-case-review-ui` (React-страница `/console`). Инфраструктура — `runtime dev` через `globalSetup`; новый NPM-скрипт `test:e2e` является единственной точкой входа.

**Language mandate:** all implementation artifacts (code, comments, test descriptions, CI scripts, fixture data) MUST be written in English. Spec narrative may remain in Russian.

## Glossary

- **E2E Suite**: Automated verification suite (`npm run test:e2e`) that launches a real browser against the running application and reports a machine-readable pass/fail verdict.
- **Delivery Gate**: The rule that a feature task is not marked done until the E2E Suite passes. A failing suite means the task is incomplete regardless of code state.
- **Real Browser**: A Chromium browser instance controlled programmatically without mocking the DOM (not jsdom). The browser executes actual JavaScript, renders CSS, and fires real network requests.
- **Global Setup**: A vitest `globalSetup` module that starts `runtime dev` before any test file runs and shuts it down after all tests complete.
- **Health Check**: An HTTP GET request to the dev server base URL (`http://localhost:3000`) that must return HTTP 2xx before any test is allowed to run.
- **Demo Material Set**: The three fixture materials built into the application backend: `mat-001`, `mat-002`, `mat-003`. These are available without AWS credentials.
- **Fact X**: The specific disputed transaction fact that is confirmed only by `mat-003` ("Payment statement"). Its `sourceId` must be `mat-003` after that material is added to the selection.
- **Boundary Check**: A test-level assertion that the network request body sent to `POST /cases/review` contains exactly and only the `materialIds` the user selected in the UI.
- **Model Input Inspection at Network Level**: Intercepting the outbound HTTP request to `POST /cases/review` from the browser and reading its JSON body to verify `materialIds` before the backend processes it.
- **Theme Reference**: The computed CSS values on the rendered `/console` page that must match the visual reference established in `public/website/index.html`.
- **Headless Mode**: Browser execution without a visible window, suitable for CI environments. Enabled by default; can be overridden locally via environment variable.
- **Screenshot on Failure**: A PNG file captured by the E2E Suite at the moment a test assertion fails, saved to a known output directory for inspection.

## Requirements

### Requirement 1: Delivery Gate

**User Story:** As an engineer, I want every feature task to require a passing E2E suite before it is marked done, so that "delivered" means "verified in a real browser," not "code written."

#### Acceptance Criteria

1. WHEN a feature task is completed, THE Delivery Gate SHALL require the E2E Suite to pass before the task status is set to done.
2. IF the E2E Suite reports one or more failing tests, THEN THE Delivery Gate SHALL treat the feature task as incomplete.
3. THE E2E Suite SHALL produce a machine-readable exit code: exit 0 on full pass, non-zero on any failure, so that CI pipelines and agent runners can read the verdict without parsing human-readable output.
4. THE E2E Suite SHALL complete all six verification scenarios within 60 seconds in headless mode on a standard developer machine.

### Requirement 2: Application Startup and Teardown

**User Story:** As an engineer, I want the E2E suite to manage the dev server lifecycle automatically, so that I run a single command without manual server setup.

#### Acceptance Criteria

1. WHEN the E2E Suite is started via `npm run test:e2e`, THE Global Setup SHALL launch `runtime dev` as a child process before any test file is loaded.
2. WHEN `runtime dev` is launched, THE Global Setup SHALL perform a Health Check (HTTP GET to `http://localhost:3000`) and SHALL NOT proceed to run any test until the Health Check returns HTTP 2xx.
3. IF the Health Check does not succeed within 30 seconds of process launch, THEN THE Global Setup SHALL terminate the child process and fail the entire suite with the message `"Dev server did not become ready within 30 seconds"`.
4. WHEN all tests have completed (pass or fail), THE Global Teardown SHALL terminate the `runtime dev` child process and release the port.
5. THE E2E Suite SHALL require no AWS credentials and SHALL rely exclusively on the Demo Material Set served by local demo fixtures.

### Requirement 3: Console Page Renders Correctly

**User Story:** As an engineer, I want the E2E suite to verify that the `/console` page renders without errors and shows all expected UI elements, so that a broken deployment is caught immediately.

#### Acceptance Criteria

1. WHEN THE E2E Suite navigates to `/console` in a Real Browser, THE Verification Test SHALL confirm the page renders without any uncaught JavaScript errors in the browser console.
2. WHEN the `/console` page is loaded, THE Verification Test SHALL confirm the brand element containing the text "Capsule" is visible in the DOM.
3. WHEN the `/console` page is loaded, THE Verification Test SHALL confirm the Material Selector shows all three Demo Material Set entries: `mat-001`, `mat-002`, and `mat-003`.
4. WHEN the `/console` page is loaded before any material is selected, THE Verification Test SHALL confirm the "Run review" button is present in the DOM and is disabled (not clickable).
5. IF any of the assertions in criteria 1–4 fail, THEN THE E2E Suite SHALL save a Screenshot on Failure to the configured output directory.

### Requirement 4: Full User Scenario — Bounded Case Review via UI

**User Story:** As an engineer, I want the E2E suite to run the complete `capsule-bounded-case-review` acceptance scenario through the UI, so that the full stack (UI → request → backend → summary rendering) is verified in a single automated run.

#### Acceptance Criteria

1. WHEN the user selects `mat-001` and `mat-002` (two of three materials) and activates "Run review," THE Verification Test SHALL confirm the Summary Panel appears in the DOM.
2. WHEN the Summary Panel appears after a two-material selection, THE Verification Test SHALL confirm the facts section contains at least one fact entry with a `sourceId` chip whose value is one of `mat-001` or `mat-002`.
3. WHEN the Summary Panel appears after a two-material selection, THE Verification Test SHALL confirm the unconfirmed section contains Fact X — the disputed transaction amount — marked as unconfirmed.
4. WHEN the Summary Panel appears after a two-material selection, THE Verification Test SHALL confirm the requested section names `mat-003` / "Payment statement" as the missing material needed to confirm Fact X.
5. WHEN the user then adds `mat-003` to the selection and re-runs the review, THE Verification Test SHALL confirm the facts section contains Fact X with `sourceId` equal to `"mat-003"`.
6. WHEN the user re-runs the review with all three materials selected, THE Verification Test SHALL confirm the unconfirmed section is empty or does not contain Fact X.
7. IF any of the assertions in criteria 1–6 fail, THEN THE E2E Suite SHALL save a Screenshot on Failure capturing the current state of the Summary Panel.

### Requirement 5: Theme Visual Parity

**User Story:** As an engineer, I want the E2E suite to verify that the computed CSS on the rendered page matches the visual reference, so that theme regressions are caught automatically.

#### Acceptance Criteria

1. WHEN THE E2E Suite reads the computed background color of the page root element, THE Verification Test SHALL confirm the value is within an acceptable tolerance of `#0a0c10` (ink-dark).
2. WHEN THE E2E Suite reads the computed color of the primary accent element, THE Verification Test SHALL confirm the value is within an acceptable tolerance of `#ffba66`.
3. WHEN THE E2E Suite scans rendered text elements in the console/feed area, THE Verification Test SHALL confirm at least one element has a `font-family` computed value containing a monospace typeface (one of: `ui-monospace`, `SF Mono`, `Menlo`, `monospace`).
4. WHEN THE E2E Suite reads the computed `transform` property of the console panel element on initial render, THE Verification Test SHALL confirm the value contains `matrix3d` or the string `perspective` applied via a CSS `transform`, confirming the tilt effect is active.
5. IF any of the assertions in criteria 1–4 fail, THEN THE E2E Suite SHALL save a Screenshot on Failure and SHALL include the actual computed CSS value in the test failure message.

### Requirement 6: Backend Boundary Check via Network Interception

**User Story:** As an engineer, I want the E2E suite to intercept the outbound request to `POST /cases/review` and verify that `materialIds` matches exactly the user's selection in the UI, so that the UI enforces the data boundary at the network level before the backend enforces it.

#### Acceptance Criteria

1. WHEN the user selects exactly `mat-001` and `mat-002` and activates "Run review," THE E2E Suite SHALL intercept the HTTP request to `POST /cases/review` via Model Input Inspection at Network Level and read the request body.
2. WHEN the request body is read, THE Verification Test SHALL confirm the `materialIds` array contains `"mat-001"` and `"mat-002"` and contains no other values.
3. THE Verification Test SHALL confirm the `materialIds` array does NOT contain `"mat-003"` when `mat-003` is not selected in the UI.
4. WHEN the user later adds `mat-003` and re-runs the review, THE Verification Test SHALL confirm the intercepted `materialIds` array contains all three values: `"mat-001"`, `"mat-002"`, and `"mat-003"`.
5. IF any of the assertions in criteria 1–4 fail, THEN THE E2E Suite SHALL include the actual intercepted request body in the test failure message.

## Production-Grade Standard

This section defines the bar that every delivered feature must meet. The E2E suite is the mechanical enforcer of this bar. A passing `npm run test:e2e` exit 0 is evidence that the standard is met, not merely that tests ran.

### What "Production-Grade" Means in This Project

A production-grade feature is one where:

1. **The backend endpoint responds correctly without external credentials.** `POST /cases/review` runs in `runtime dev` mode. When AWS credentials are unavailable (the common local case), the handler MUST NOT crash or return 500. It MUST degrade gracefully: empty history (no DynamoDB), no retrieved docs (no OpenSearch), and return a valid `CaseSummary` with Fact X in `unconfirmed[]` and `requested[]`. An unhandled AWS SDK error that surfaces as 500 to the browser is a production defect.

2. **Every UI element that the user can see matches the visual reference.** The `/console` page must visually match `public/website/index.html`: the accent color (#ffba66), background (#0a0c10), console panel perspective tilt, and button styles. A button with the wrong color or missing hover effect is a production defect.

3. **Every page in the application is intentional.** No page shows "AI Chat Application" boilerplate or a list of API instructions. The `/` route must render a meaningful landing page — either the reference hero from `public/website/index.html` or a redirect to `/console`. A page that shows scaffolding copy is a production defect.

4. **The end-to-end scenario completes without error.** A user can open `/console`, select two materials, type a message, click "Run review," and receive a `CaseSummary` rendered on screen — all without opening the browser console and all within the 15-second test timeout. A scenario that times out or shows an error panel is a production defect.

### Requirement 7: Production-Grade Endpoint Behavior Under Local Conditions

**User Story:** As an engineer, I want `POST /cases/review` to return a valid response locally without AWS credentials, so that the full scenario can be verified without deploying to AWS.

#### Acceptance Criteria

1. WHEN `runtime dev` is running without DynamoDB credentials, THE handler SHALL return HTTP 200 with a valid `CaseSummary` (history defaults to `[]`).
2. WHEN `runtime dev` is running without OpenSearch credentials, THE handler SHALL return HTTP 200 with a valid `CaseSummary` (retrieved context defaults to `[]`, materials are sourced directly from the fixture registry).
3. WHEN both DynamoDB and OpenSearch are unavailable, THE handler SHALL still produce a `CaseSummary` with Fact X in `unconfirmed[]` and `mat-003` in `requested[]` for a two-material request (`["mat-001","mat-002"]`).
4. THE handler SHALL never return HTTP 500 due to a missing AWS credential when running in `runtime dev` mode against fixture materials.

### Requirement 8: Production-Grade UI — Every Element Intentional

**User Story:** As an engineer, I want every rendered element in the application to be intentional and production-ready, so that the application reflects the standard of the visual reference.

#### Acceptance Criteria

1. THE `/` route SHALL render a page that is intentional — either the hero landing from `public/website/index.html` (brand, headline, lede, CTA row) or a client-side redirect to `/console`. It SHALL NOT render scaffolding copy ("AI Chat Application", "API Endpoint", code examples, or build instructions).
2. THE "Run review" button on `/console` SHALL render with background color `rgb(255, 186, 102)` (#ffba66) and foreground color `rgb(21, 17, 12)` (#15110c).
3. THE console panel element SHALL have a CSS `transform` containing `perspective` on initial render (tilt effect active).
4. THE `/console` page SHALL render without any uncaught JavaScript errors in the browser console.

### Defect Registry

All defects found by the E2E suite are tracked in the single bugfix spec `capsule-production-defects`. That spec is the living registry: when `npm run test:e2e` exits non-zero, the failing tests identify which defects need fixes. When it exits 0, all defects are resolved and the application is production-grade delivered.

See: `.kiro/specs/capsule-production-defects/bugfix.md`

| ID | Defect | Status |
|----|--------|--------|
| BUG-001 | `POST /cases/review` returns 500 without AWS credentials in dev mode | Open |
| BUG-002 | "Run review" button renders with incorrect color (not #ffba66) | Open |
| BUG-003 | `/` route renders scaffolding copy instead of intentional landing content | Open |

## Non-Functional Requirements

### NFR 1: Headless Execution

THE E2E Suite SHALL run the Real Browser in headless mode by default. WHERE the environment variable `E2E_HEADED=true` is set, THE E2E Suite SHALL run the browser in headed mode for local debugging without changing any other behavior.

### NFR 2: Screenshots on Failure

WHEN a test assertion fails, THE E2E Suite SHALL automatically save a PNG screenshot to `./out/e2e-screenshots/` with a filename that includes the test name and a timestamp. THE E2E Suite SHALL not save screenshots for passing tests.

### NFR 3: No External Dependencies at Runtime

THE E2E Suite SHALL require no AWS credentials, no live OpenSearch, and no live DynamoDB. The backend SHALL serve all test responses from the Demo Material Set via local demo fixtures. This requirement applies to all six verification scenarios.

### NFR 4: CI Compatibility

THE E2E Suite SHALL be executable in a standard CI container that has Node.js and Chromium available. THE E2E Suite SHALL not require a display server (X11, Wayland) in headless mode. The exit code behavior specified in Requirement 1 criterion 3 SHALL be the sole pass/fail signal for CI.

### NFR 5: Language

THE E2E Suite source code, comments, test description strings, fixture data, CI scripts, and all generated output MUST be written in English.
