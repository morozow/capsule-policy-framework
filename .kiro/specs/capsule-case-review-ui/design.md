# Design Document: capsule-case-review-ui

## Overview

Boundary Console — React-страница на роуте `/console`, переносящая визуальный эталон `public/website/index.html` в Material UI v7 + Emotion и реализующая один рабочий сценарий поверх готового бэкенда `POST /cases/review` (спека `capsule-bounded-case-review`): выбор материалов демо-набора → ввод обращения → разбор → сводка `CaseSummary` (факты с чипами sourceId, unconfirmed, requested) → явное добавление недостающего материала → повторный разбор.

Ключевые решения (обоснование):

- **Тема как единственный источник стилей** — все константы эталона переносятся в один `createTheme` (`src/theme/capsule.theme.ts`) + минимальный набор CSS-классов для эффектов, не имеющих MUI-механизма (grid-фон, perspective-поворот, keyframes). Никаких inline-стилей вне темы; паритет с эталоном проверяем unit-сверкой констант.
- **Чистые функции view-model** — логика UI (выбор материалов, формирование тела запроса, построение модели сводки, state machine) вынесена в `src/lib/caseConsole.logic.ts` как чистые функции без React. Это делает свойства UI-P1..UI-P3 property-тестируемыми (fast-check) без рендера, а компоненты — тонкими.
- **Enum-driven state machine** (правило воркспейса: никаких строковых объединений) — `WorkspaceState`, `ConsolePhase`, `FeedEventKind` как `enum`; типы `Fact`/`CaseSummary` дублируются во фронтенде как DTO-контракт (бэкенд-типы недоступны браузерному бандлу, см. NFR 7.4).
- **fetch, а не axios** — без новых зависимостей; относительный URL `/cases/review` работает и в dev-прокси, и за API Gateway.
- **Language mandate** — every implementation artifact in English: code, identifiers, comments/JSDoc, test data, commit messages; UI copy (labels, buttons, statuses, console feed lines, errors) in English; matches the reference page's English copy style (`public/website/index.html` is English — "runtime: healthy", "Request early access", etc.). Use the reference page's existing English strings as canonical UI vocabulary ("context in", "policy", "agent", "guard", "human", "● runtime: healthy", "Approve"). Spec narrative remains Russian; UI must contain no Russian text.

Не реализовывается (YAGNI, окно ~2 часа): иконки `@mui/icons-material` (в эталоне иконок нет — текстовые глифы ●/✓/⚠ переносятся как есть; экономия ~80KB+ бандла), навигация на другие страницы, международлизация, дополнительный дизайн поверх эталона.

## Architecture

Поток данных (одна страница, один сценарий):

```mermaid
sequenceDiagram
    participant U as Сотрудник
    participant CP as ConsolePage (state machine)
    participant L as caseConsole.logic (чистые функции)
    participant A as caseReviewApi (fetch)
    participant BE as POST /cases/review (готово)

    U->>CP: toggle материала / ввод обращения
    CP->>L: updateSelection / validateLaunch
    CP->>CP: materialIds (Set), message
    U->>CP: запуск разбора
    CP->>L: buildReviewRequest(state)
    CP->>A: postCaseReview({caseId, message, materialIds})
    A->>BE: POST /cases/review
    BE-->>A: 200 CaseSummary | 400 {error} | 500
    A-->>CP: CaseSummary | ApiError
    CP->>L: reduceState(событие)
    CP->>L: buildSummaryViewModel / buildFeedLines
    CP-->>U: SummaryPanel + ConsoleFeed + approve-действие
    U->>CP: "Add material" (requested)
    CP->>L: applyRequestedMaterial → расширенный выбор
    CP->>A: повторный POST (расширенные materialIds)
```

Компонентная структура (новое — сплошным, существующее — курсивом):

```mermaid
flowchart LR
    subgraph New["Новые модули фронтенда"]
        TH["capsule.theme.ts<br/>createTheme + CSS-эффекты"]
        CP["pages/ConsolePage.tsx"]
        CRP["components/case/CaseReviewPanel.tsx"]
        SP["components/case/SummaryPanel.tsx"]
        CF["components/case/ConsoleFeed.tsx"]
        LOGIC["lib/caseConsole.logic.ts<br/>чистые функции + enums"]
        API["api/caseReviewApi.ts<br/>fetch-клиент + DTO"]
        TST["themeParity.constants.ts<br/>константы эталона для теста"]
    end
    subgraph Existing["Существующие"]
        APP["App.tsx (+ThemeProvider)"]
        RT["routes.tsx (+ /console)"]
        RR["react-router 7"]
    end
    CP --> LOGIC & CRP & CF
    CRP --> SP
    SP --> LOGIC
    CP --> API
    APP --> TH & RT
    RT --> CP
```

SSR-инварианты (Req 7.3): первый рендер не обращается к `window`/`document`/`localStorage`; `fetch` только в обработчиках (не в render); в JSX нет `Date.now()`/рандома (метки времени строк feed вычисляются в `useEffect`, не в render); reduced-motion — `matchMedia` в `useEffect`.

## Components and Interfaces

### 1. Зависимости

Добавить в `package.json` (dependencies):

```json
"@mui/material": "^7.3.0",
"@emotion/react": "^11.14.0",
"@emotion/styled": "^11.14.0"
```

- **MUI v7** — стабильна с 26.03.2025, полная поддержка React 19 ([release announcement](https://mui.com/blog/material-ui-v7-is-here/), [upgrade guide](https://mui.com/material-ui/migration/upgrade-to-v7/)). Актуальная линия 7.3.x.
- **`@mui/icons-material` — НЕ устанавливаем.** В эталоне нет иконок (текстовые глифы ●, ✓, ⚠, ✗), пакет добавил бы ~80KB+ к бандлу. Решение: глифы как строковые константы.
- `@emotion/react` + `@emotion/styled` — peer-обязательные для MUI v7.

Установка: `yarn add @mui/material@^7.3.0 @emotion/react@^11.14.0 @emotion/styled@^11.14.0` (yarn 1 — packageManager проекта).

### 2. Тема: `src/theme/capsule.theme.ts`

Единственный `createTheme` (режим dark), все значения — из `:root` и правил эталона:

```typescript
import { createTheme } from '@mui/material/styles';

export const CAPSULE_PALETTE = {  // экспорт для теста паритета
    bg: '#0a0c10', panel: '#10141b', line: '#1f2632',
    ink: '#e8ecf3', dim: '#7d8797', lede: '#b9c1cd',
    accent: '#ffba66', accentDim: '#ffba6688',
    ok: '#4ade80', warn: '#fbbf24', denied: '#f87171',
    chipBorder: '#2c3646', chipBg: '#1a2230', chipColor: '#aebccd',
    chipHotBorder: '#ffba6688', chipHotBg: '#2a2013',
    consoleTop: '#131824', consoleBottom: '#0d1119', consoleBar: '#0e131c',
    approveBg: '#1a1509', approveBorder: '#ffba6655', approveText: '#d8c9a8',
    ctaText: '#15110c',
} as const;

export const CAPSULE_EASING = 'cubic-bezier(.22, .61, .36, 1)';
export const CAPSULE_MOTION = { easing: CAPSULE_EASING, duration: 600 } as const;

export const capsuleTheme = createTheme({
    palette: {
        mode: 'dark',
        background: { default: '#0a0c10', paper: '#10141b' },
        primary: { main: '#ffba66', contrastText: '#15110c' },
        text: { primary: '#e8ecf3', secondary: '#7d8797' },
        success: { main: '#4ade80' },
        warning: { main: '#fbbf24' },
        error: { main: '#f87171' },
        divider: '#1f2632',
    },
    typography: {
        fontFamily: 'system-ui, sans-serif',
        body1: { fontSize: 16, lineHeight: 1.55 },
        h1: {
            fontSize: 'clamp(2.4rem, 5.4vw, 4.3rem)',
            lineHeight: 1, letterSpacing: '-.03em',
        },
        mono: {   // отдельный variant для feed/chips/статусов
            fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
            fontSize: '.84rem', lineHeight: 1.75,
        },
    },
    shape: { borderRadius: 10 },
    transitions: { easing: { ease: CAPSULE_EASING }, duration: { enteringScreen: 600 } },
    components: { /* см. таблицу ниже */ },
});
```

Components-дефолты (все — прямые значения эталона):

| Компонент | Дефолт |
|---|---|
| `MuiButton` (variant `cta`) | backgroundColor `#ffba66`, color `#15110c`, fontWeight 700, fontSize .92rem, radius 10, border 1px accent; `:hover` — `translateY(-2px)`, `boxShadow: 0 10px 34px #ffba6633` |
| `MuiButton` (variant `ghost`) | transparent, color `#e8ecf3`, border 1px `#1f2632`; hover — border accent, без shadow |
| `MuiChip` | border 1px `#2c3646`, bg `#1a2230`, color `#aebccd`, fontSize .72rem, radius 6, variant outlined default |
| `MuiChip` (класс `hot`) | border `#ffba6688`, color `#ffba66`, bg `#2a2013` |
| `MuiPaper` (класс `console`) | `background: linear-gradient(180deg, #131824, #0d1119)`, border 1px `#1f2632`, radius 16, `boxShadow: 0 30px 80px #000000aa` |
| `MuiTextField` | mono-шрифт для field обращения, border `#1f2632`, focused border accent |
| `MuiCheckbox` | color accent, checked `#ffba66`, radius 3 |
| `MuiLinearProgress` | bar bg `#ffba66`, track `#1a2230`, height 2, radius 6 |
| `MuiAlert` (стандартный error/warn) | bg `#1a1509`/`#2a2013`-тона, border dashed `#ffba6655` для approve-стиля, mono .8rem |

Радиусы: base 10 (кнопки/inputs), панели 12 (approve) / 16 (консоль), чипы 6 — через `shape.borderRadius: 10` + явные значения в sx.

### 3. Эффекты без MUI-механизма — `src/theme/capsule.effects.ts`

Ключевые строки CSS эталона переносятся как styled-объекты/глобальные keyframes, инжектируемые через `GlobalStyles` из `@mui/material` (один компонент в `capsule.effects.ts`):

- **`EngineeringGridBackground`**: fixed-слой (`::before` эталона) — `position: fixed; inset: 0; pointer-events: none; background: linear-gradient(#ffffff08 1px, transparent 1px) 0 0/100% 56px, linear-gradient(90deg, #ffffff08 1px, transparent 1px) 0 0/56px 100%; mask: radial-gradient(ellipse at 50% 30%, #000 30%, transparent 75%)`.
- **Perspective-консоль**: CSS-класс `capsule-console-tilt` — `transform: perspective(1200px) rotateY(-4deg) rotateX(1.5deg); transition: transform .6s cubic-bezier(.22,.61,.36,1);` `:hover { transform: none }`.
- **Анимация строк feed**: keyframes `@keyframes capsule-ln { to { opacity: 1; transform: none } }`; строка: `opacity: 0; transform: translateY(6px); animation: capsule-ln .45s cubic-bezier(.22,.61,.36,1) forwards`.
- **Курсор**: `@keyframes capsule-blink { 50% { opacity: 0 } }`; элемент `width: 8px; height: 15px; background: #ffba66; animation: capsule-blink 1s steps(2) infinite`.
- **Approve-панель**: показывается по состоянию (`.show` → `opacity: 1`); стили — border 1px dashed `#ffba6655`, bg `#1a1509`, mono .8rem, color `#d8c9a8`, radius 12, transition opacity .4s.
- **Фон body**: `radial-gradient(ellipse 70% 50% at 50% -10%, #1a2130, transparent), #0a0c10` — на `body` через `CssBaseline` sx-инъекцию.
- **Reduced motion**: `useReducedMotion`-хук MUI + `@media (prefers-reduced-motion: reduce) { .capsule-ln, .capsule-cursor { animation: none; opacity: 1; transform: none } .capsule-console-tilt { transition: none } }`; в JS — гвард `const reduced = useReducedMotion()` отключает перспектива-поворот (transform: none) и stream-таймеры строк feed (строки появляются мгновенно). `matchMedia` вызывается хуком внутри React-эффектов, не в первом рендере.

### 4. Структура компонентов

```
src/
├── api/
│   └── caseReviewApi.ts        # fetch-клиент POST /cases/review
├── components/case/
│   ├── CaseReviewPanel.tsx     # левая колонка: селектор + обращение + запуск
│   ├── SummaryPanel.tsx         # сводка: facts/unconfirmed/requested
│   └── ConsoleFeed.tsx          # правая консоль: feed + approve + status
├── lib/
│   ├── caseConsole.logic.ts     # чистые функции + enums + демо-константы
│   └── __tests__/               # PBT + unit
├── pages/
│   └── ConsolePage.tsx          # layout эталона + state machine
└── theme/
    ├── capsule.theme.ts
    ├── capsule.effects.ts
    └── __tests__/themeParity.test.ts
```

**`src/pages/ConsolePage.tsx`** — воспроизводит layout эталона:

- Sticky top-bar: brand-dot (10px, radius 3, accent, glow `0 0 14px #ffba66`) + «Capsule», nav (Boundary/Approvals/Compliance/Spec — на `/` и `/console`), runtime status «● runtime: healthy» (ok-цвет, mono .74rem).
- Main: grid `1.05fr 1fr`, gap `clamp(24px, 4vw, 64px)`, width `min(1180px, 92vw)`, collapse в 1fr при <960px. Слева — hero-текст эталона (h1 с `em`-акцентом) + `CaseReviewPanel`; справа — Paper-консоль с tilt-классом, `ConsoleFeed`, approve-панель, status-bar «● agent executing inside selected context».
- Footer: «The capsule is small. **The system it enables is not.** — Kiroween · Raman Marozau».
- Владеет состоянием: `workspaceState` (enum), `selectedMaterialIds` (Set<string> в useState), `message`, `summary`, `lastRequestMaterialIds`, `feedLines`, `history` (массив прошлых сводок — повторный разбор сохраняет историю в UI).

**`src/components/case/CaseReviewPanel.tsx`** — селектор материалов (чипы mat-001/mat-002/mat-003 из констант демо-набора с title), multiline-TextField обращения, кнопка запуска "Run review" (variant cta; disabled при running/пустом выборе), инлайн-подсказка при невалидном запуске (Req 2.6: не отправлять запрос; текст подсказки — английский, например "Select at least one material" / "Enter the assignment message"). Клик по чипу → `updateSelection`.

**`src/components/case/SummaryPanel.tsx`** — принимает view-model (из `buildSummaryViewModel`): факты (текст + чип sourceId; клик-раскрытие контента источника — expandable-блок с содержимым материала из демо-констант), unconfirmed (warn-стиль + reason), requested (блок с кнопкой "Add material" → `onAddMaterial(materialId)` → расширяет выбор → повторный разбор). Все подписи блока — английские, по лексике эталона: заголовки секций "Facts", "Unconfirmed", "Requested materials", кнопка "Add material".

**`src/components/case/ConsoleFeed.tsx`** — live-feed (mono, строки: `request → context selected [chips] → policy strict → agent … → summary ready`), строки появляются с анимацией `capsule-ln` (таймером в useEffect, гвард reduced-motion), мигающий курсор на последней строке в running, approve-панель в состоянии required-confirmation (демо-семантика эталона, показывается по `summary.unconfirmed.length > 0` — «⚠ action requires human approval» с кнопкой добавления первого requested-материала), status-bar. Эталонные английские строки feed и статусов (канонический словарь из эталона): `context in`, `policy: strict`, `agent: executing`, `guard: active`, `human: required`, `● runtime: healthy`, `● agent executing inside selected context`, статусы "Loading…", "Review complete", "Request failed", approve-кнопка "Approve".

**`src/api/caseReviewApi.ts`** — типизированный клиент:

```typescript
// DTO-контракт (дубль типов основной спеки — браузерный бандл не импортирует серверный код)
export interface CaseSummaryDto {
    caseId: string;
    facts: Array<{ fact: string; sourceId: string }>;
    unconfirmed: Array<{ fact: string; reason: string }>;
    requested: Array<{ materialId: string; materialTitle: string; why: string }>;
    timestamp: string;
}
export interface CaseReviewRequestDto { caseId: string; message: string; materialIds: string[]; }

export type CaseReviewResult =
    | { kind: 'ok'; summary: CaseSummaryDto }
    | { kind: 'bad-request'; error: string }     // 400 {error}
    | { kind: 'failure' };                        // 500 / сеть

export async function postCaseReview(request: CaseReviewRequestDto, signal?: AbortSignal): Promise<CaseReviewResult>;
```

Относительный URL `'/cases/review'`, `credentials: 'same-origin'`, JSON-headers, таймаут через AbortSignal. Маппинг статусов: 200 → ok; 400 → bad-request (parse `{error}`); остальные/`TypeError` → failure (retry).

### 5. Enum-типы и чистая логика: `src/lib/caseConsole.logic.ts`

Правило воркспейса: дискриминируемые строковые наборы оформляются `enum`.

```typescript
export enum WorkspaceState { Idle = 'idle', Running = 'running', Success = 'success', Error = 'error' }
export enum ConsolePhase { AwaitingLaunch = 'awaiting', Reviewing = 'reviewing', AwaitingApproval = 'awaiting-approval' }
export enum FeedEventKind { Request = 'request', Context = 'context', Policy = 'policy', Agent = 'agent', Summary = 'summary', Error = 'error' }
export enum LaunchBlockReason { NoMessage = 'no-message', NoMaterials = 'no-materials' }

export const DEMO_MATERIALS = [
    { materialId: 'mat-001', title: 'Client application', content: '...' },
    { materialId: 'mat-002', title: 'Support correspondence', content: '...' },
    { materialId: 'mat-003', title: 'Payment statement', content: '...' },  // факт X — только mat-003
] as const;
export const DEMO_CASE_ID = 'case-demo-001';
```

Чистые функции (без React, без DOM):

```typescript
/** UI-P1: toggle материала; состав меняется только этим действием. */
export function updateSelection(current: ReadonlySet<string>, materialId: string): ReadonlySet<string>;

/** Валидация запуска: whitespace-сообщение или пустой выбор → блокировка с причиной. */
export function validateLaunch(message: string, selection: ReadonlySet<string>): { canLaunch: boolean; reason: LaunchBlockReason | null };

/** UI-P1: тело запроса точно из UI-состояния; порядок materialIds стабилен (sorted). */
export function buildReviewRequest(message: string, selection: ReadonlySet<string>): CaseReviewRequestDto;

/** requested → добавление материала монотонно расширяет выбор. */
export function applyRequestedMaterial(current: ReadonlySet<string>, materialId: string): ReadonlySet<string>;

/** View-model сводки (UI-P2/UI-P3): факты с чипом sourceId (и флагом sourceId∈lastRequest), unconfirmed с связкой requested. */
export function buildSummaryViewModel(summary: CaseSummaryDto, lastRequestMaterialIds: ReadonlySet<string>, knownMaterials: DemoMaterial[]): SummaryViewModel;

/** Строки feed по состоянию/результату — детерминированный порядок этапов. */
export function buildFeedLines(state: WorkspaceState, phase: ConsolePhase, request: CaseReviewRequestDto | null, summary: CaseSummaryDto | null): FeedLine[];

/** State machine: idle→running→success|error; события launch/resolved/rejected/failed. */
export function reduceWorkspaceState(state: WorkspaceState, event: WorkspaceEvent): WorkspaceState;
```

### 6. Интеграция

**`src/routes.tsx`** — добавить маршрут (react-router v7, конвенция массива):

```typescript
{ path: '/console', id: 'console', Component: ConsolePage }
```
(внутрь children корневого роута; `HomePage` остаётся на `/` — заглушка со ссылкой на `/console`.)

**`src/App.tsx`** — обернуть детей `RuntimeAppServer` в `ThemeProvider` + `CssBaseline` (с фоном-градиентом):

```tsx
<RuntimeAppServer>
    <ThemeProvider theme={capsuleTheme}>
        <CssBaseline />
        <CapsuleGlobalEffects />   {/* grid, keyframes из capsule.effects.ts */}
        <RuntimeRouterProvider router={router} />
    </ThemeProvider>
</RuntimeAppServer>
```

API Gateway фронтенда уже маршрутизирует неизвестные пути на SPA — `/console` работает без серверных изменений; при необходимости браузер dev-прокси `/cases/review` → ai-сервис (существующий runtime-механизм, без изменений кода).

## Data Models

DTO и view-модели (все во фронтенд-копии, не импортируют серверный код):

```typescript
// api/caseReviewApi.ts — wire-контракт (совпадает с CaseSummary основной спеки)
CaseReviewRequestDto { caseId: string; message: string; materialIds: string[] }
CaseSummaryDto      { caseId; facts: Fact[]; unconfirmed: Unconfirmed[]; requested: Requested[]; timestamp }

// lib/caseConsole.logic.ts — view-модели
SummaryViewModel {
    factBlocks: Array<{ fact: string; sourceId: string; sourceKnown: boolean; sourceContent: string | null }>;
    unconfirmedBlocks: Array<{ fact: string; reason: string; requested: Requested | null }>;  // UI-P3
    requestedBlocks: Requested[];
}
FeedLine { kind: FeedEventKind; time: string; tokens: Array<{ text: string; kind: 'key' | 'value' | 'ok' | 'warn' | 'denied' | 'chip' | 'chip-hot' }> }
WorkspaceEvent = { type: 'launch' } | { type: 'resolved'; summary: CaseSummaryDto; request: CaseReviewRequestDto } | { type: 'rejected'; error: string } | { type: 'failed' } | { type: 'reset' }
```

Хранение: только useState в ConsolePage (materialIds — Set, история — массив `[...prev, {request, summary}]`); без localStorage (SSR-инвариант; персистенция вне объёма).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

PBT применим: ядро UI-логики — чистые функции (`caseConsole.logic.ts`); рендер и тема покрываются пример-тестами и unit-сверкой констант. Свойства ниже тестируются fast-check (min 100 runs) на чистых функциях; источники — prework-анализ, после reflection объединены пересекающиеся критерии (2.1/2.2/5.1 → Property 1; 1.3/2.3/5.2 → Property 2).

### Property 1: Выбор ↔ запрос (UI-P1)

*For any* состояния выбора (любое подмножество демо-набора) и *любого* материала — (a) `buildReviewRequest` формирует тело, чей materialIds в точности равен UI-выбору (множественно, без потерянных/лишних id, порядок детерминирован); (b) `updateSelection` симметричен: toggle дважды возвращает исходное множество; (c) `applyRequestedMaterial` монотонно расширяет выбор (новое ⊇ старое, добавленный id ∈ новое).

**Validates: Requirements 2.1, 2.2, 2.4, 2.5, 5.1**

### Property 2: Provenance отображения (UI-P2)

*For any* сводки CaseSummary и *любого* lastRequestMaterialIds — каждый блок `factBlocks` содержит непустой `sourceId`-чип, а `sourceKnown` истинен iff sourceId ∈ lastRequestMaterialIds; факт с sourceId вне запроса не отображается как подтверждённый (sourceKnown = false, чип помечен).

**Validates: Requirements 1.3, 2.3, 5.2**

### Property 3: Unconfirmed ⇒ requested (UI-P3)

*For any* сводки — каждый блок `unconfirmedBlocks` с непустым reason; если в `requested[]` есть материал, соответствующий пробелу, он присоединён к unconfirmed-блоку (unconfirmed-элемент никогда не рендерится без возможного действия добавления, когда requested непуст).

**Validates: Requirements 1.3, 3.6, 5.3**

### Property 4: State machine и валидация запуска

*For any* WorkspaceState и *любого* события — `reduceWorkspaceState` даёт допустимый переход (idle/running → launch ⇒ running; running → resolved ⇒ success; running → rejected/failed ⇒ error; success/error → reset ⇒ idle; никакие другие переходы не меняют state); *для любого* сообщения из чистых whitespace или пустого выбора — `validateLaunch` блокирует запуск, для валидной пары — разрешает.

**Validates: Requirements 2.6, 3.1, 3.2, 3.3, 3.4, 3.5**

Round-trip (AC 5.4) и по-элементная сверка темы (AC 6.3) — детерминированные пример-тесты, не свойства (зависят от мока fetch и фиксированных констант эталона).

## Error Handling

| Ситуация | Поведение UI |
|---|---|
| Пустое сообщение / пустой выбор при запуске | Запрос не отправляется; инлайн-подсказка (LaunchBlockReason) под полем/селектором (Req 2.6) |
| 400 от бэкенда | `WorkspaceState.Error`, Alert с текстом `{error}` из ответа, кнопка запуска активна (исправить и повторить) |
| 500 / сеть недоступна | `WorkspaceState.Error`, сообщение "Request failed: service unavailable", кнопка "Retry" повторяет последний запрос (Req 3.5) |
| AbortSignal таймаут | Как сеть |
| Бэкенд вернул невалидный JSON при 200 | трактуется как failure (защитный parse), состояние Error |
| Повторный разбор | История не теряется: предыдущая сводка остаётся в UI-истории, feed дополняется новыми строками (Req 3.7) |
| Раскрытие источника факта | контент берётся из клиентских DEMO-констант (никаких доп. запросов) |

## Testing Strategy

Двойной подход: property-тесты на чистые функции + пример-тесты RTL на компоненты/сценарии; theme-parity — unit-сверка.

- **`src/lib/__tests__/caseConsole.logic.property.test.ts`** — fast-check, ≥100 runs, тег `**Feature: capsule-case-review-ui, Property {N}: {text}**`:
  - Property 1: генератор подмножеств DEMO_MATERIALS + произвольные id; проверка тела запроса/toggle/applyRequested.
  - Property 2: генератор случайных CaseSummary (facts с sourceId ∈/∉ выбранного) → view-model инварианты.
  - Property 3: генератор unconfirmed/requested-связок.
  - Property 4: генератор последовательностей событий state machine + whitespace-строки для validateLaunch.
- **`src/lib/__tests__/caseConsole.logic.test.ts`** (unit): демо-кейсы — mat-001+mat-002 → факт X unconfirmed + requested mat-003; mat-003 добавлен → fact с sourceId mat-003 (round-trip, AC 5.4).
- **`src/pages/__tests__/ConsolePage.test.tsx`** (RTL, мок fetch): сценарий приёмки Req 6 — выбор 2/3 материалов, ввод обращения, запуск (assert POST-тело), сводка с фактами/чипами/unconfirmed/requested, клик "Add material" → assert нового POST с расширенными materialIds и отображения факта X со ссылкой mat-003; состояния idle/loading/success/error (400 и network-fail); SSR-smoke: `renderToString` без window не падает.
- **`src/theme/__tests__/themeParity.test.ts`**: объект `capsuleTheme.palette`/typography/shape сверяется с `themeParity.constants.ts` (значения, извлечённые из CSS эталона: bg #0a0c10, accent #ffba66, ink #e8ecf3, dim #7d8797, ok #4ade80, warn #fbbf24, denied #f87171, line #1f2632, radius 10/12/16/6, easing, clamp h1, mono-stack) — машинный чек-лист AC 6.3.
- **Smoke (manual/CI)**: `yarn build` — bundle <500KB gzip (проверка размера артефакта); grep-инвариант: в `src/api`, `src/pages`, `src/components`, `src/lib` нет импортов `@aws-sdk/*`/сервисов (NFR 7.4).

PBT не применяется к: визуальным эффектам (анимации, perspective, grid — паритет константами), fetch-слою (мок в пример-тестах), инфраструктуре роутинга.

## Файлы: создать / изменить

**Создать**:
1. `src/theme/capsule.theme.ts` — createTheme + CAPSULE_PALETTE/CAPSULE_MOTION экспорты.
2. `src/theme/capsule.effects.ts` — GlobalStyles (grid, keyframes ln/blink), tilt-класс, useReducedMotion-гварды.
3. `src/lib/caseConsole.logic.ts` — enums, DEMO-константы, чистые функции.
4. `src/api/caseReviewApi.ts` — DTO + postCaseReview.
5. `src/pages/ConsolePage.tsx` — layout + state machine.
6. `src/components/case/CaseReviewPanel.tsx`, `SummaryPanel.tsx`, `ConsoleFeed.tsx`.
7. Тесты: `src/lib/__tests__/caseConsole.logic.property.test.ts`, `caseConsole.logic.test.ts`, `src/pages/__tests__/ConsolePage.test.tsx`, `src/theme/__tests__/themeParity.test.ts`.

**Изменить**:
- `package.json` — + `@mui/material`, `@emotion/react`, `@emotion/styled` (+ `@testing-library/react`, `fast-check`, `@testing-library/jest-dom` в devDependencies, если их ещё нет).
- `src/routes.tsx` — + роут `/console`.
- `src/App.tsx` — + ThemeProvider/CssBaseline/CapsuleGlobalEffects.
- `src/index.tsx` — только если точки входа тестов/рендера требуют (не планируется).

**Не трогать**: бэкенд (`case-review.handlers.ts`, services, ties, cdk).

## Риски и компромиссы

- **Бандл MUI** (~90–100KB gzip core) — tree-shaking работает по used-exports с v7; без `@mui/icons-material`; контроль: `yarn build` + проверка <500KB (NFR 7.2). Mitigation при превышении: транспил-импорты `@mui/material/Button` вместо namespace-import.
- **Emotion SSR** — MUI v7 поддерживает SSR через `@emotion/react` из коробки (App Emotion cache в `@worktif/runtime` SSR-пайплайне); риск рассинхрона гидратации снят запретом Date.now/рандома в JSX (Req 7.3).
- **CSS-эффекты вне темы** — GlobalStyles-инъекция держится в одном модуле `capsule.effects.ts`, паритет с эталоном покрыт theme-parity-тестом; при расхождении — правка констант в одном месте.
- **Демо-контент в клиенте** (DEMO_MATERIALS с content) — сознательно: раскрытие источника без второго endpoint; это публичные демо-материалы, не секреты; контент mat-003 совпадает с серверным fixture.
- **fetch без отмены гонок** — AbortSignal передаётся, при повторном запуске предыдущий запрос abort'ится (state machine не даёт launch из running, так что гонка ограничена retry из error).
- **2-часовое окно** — 10 файлов, все маленькие; самый крупный — ConsolePage; при нехватке времени first cut: без истории повторов и клик-раскрытия источников (опциональные части AC 1.3/3.7).
