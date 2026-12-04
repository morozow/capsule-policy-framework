# Implementation Plan: capsule-case-review-ui (Boundary Console)

## Overview

Реализация одного экрана Boundary Console (роут `/console`) поверх готового бэкенда `POST /cases/review` (спека `capsule-bounded-case-review`). TypeScript/React 19/Material UI v7 + Emotion. Порядок: зависимости → тема (константы эталона) → чистая логика + api-клиент → property-тесты на логику → компоненты → интеграция (роут, ThemeProvider) → RTL-приёмка сценария Req 6 → сборка и инварианты бандла. Объём — один экран, один сценарий, YAGNI (без `@mui/icons-material`, без истории сверх UI-state, без новых библиотек).

Дизайн-документ использует конкретный язык (TypeScript) — псевдокода нет, вопрос о выборе языка не требуется.

Замечание к среде: на момент составления плана в `package.json` отсутствует не только MUI/Emotion, но и тест-инфраструктура (vitest/jest, fast-check, @testing-library/*) — существующий `chat.handlers.property.test.ts` импортирует `@jest/globals`/`fast-check` без установленных зависимостей. Поэтому задача 1 устанавливает и runtime-, и dev-зависимости, и добавляет скрипт `test`.

## Tasks

- [ ] 1. Установить зависимости (runtime + тест-инфраструктура)
  - `yarn add @mui/material@^7.3.0 @emotion/react@^11.14.0 @emotion/styled@^11.14.0` (точные версии из design, раздел «Зависимости»)
  - `yarn add -D vitest jsdom fast-check @testing-library/react @testing-library/jest-dom @testing-library/user-event` (в проекте нет ни одного тест-раннера; выбор vitest — единый runner для unit/PBT/RTL, меньше конфигурации чем jest)
  - Создать `vitest.config.ts`: `environment: 'jsdom'`, `globals: true`, `setupFiles` c `@testing-library/jest-dom`; добавить скрипт `"test": "vitest --run"` в `package.json`
  - **НЕ устанавливать** `@mui/icons-material` (бандл, глифы ●/✓/⚠ как строковые константы)
  - Критерий завершения: `yarn install` без ошибок; `yarn test --run` выполняется (0 тестов, exit 0); `@mui/material` в dependencies с версией ^7.3.0
  - _Requirements: 4.1, 7.1, 7.5_

- [ ] 2. Тема CapsuleTheme — перенос эталона public/website/index.html
  - [ ] 2.1 Создать `src/theme/capsule.theme.ts`
    - Единственный `createTheme` (dark) по design-доку: palette (bg/panel/line/ink/dim/accent/ok/warn/denied, фон radial #1a2130), typography (system-ui 16/1.55, h1 clamp(2.4rem,5.4vw,4.3rem) -.03em, mono-variant .84rem/1.75), shape.borderRadius 10, transitions (easing cubic-bezier(.22,.61,.36,1), 600ms), components-дефолты (MuiButton cta/ghost, MuiChip, MuiPaper console, MuiTextField mono, MuiCheckbox, MuiLinearProgress, MuiAlert) из таблицы design-дока
    - Экспортировать `CAPSULE_PALETTE`, `CAPSULE_EASING`, `CAPSULE_MOTION` (для паритет-теста)
    - Файлы: `src/theme/capsule.theme.ts`
    - Критерий: `tsc` компилирует модуль; все значения пиксель-в-пиксель из `:root` эталона
    - _Requirements: 4.1, 4.2, 4.3, 4.6_
  - [ ] 2.2 Создать `src/theme/themeParity.constants.ts`
    - Извлечь машинный чек-лист AC 6.3 из `public/website/index.html` как константы: цвета палитры, mono-stack, clamp h1, радиусы 10/12/16/6, easing, шаг grid 56px, blink 1s steps(2), ln-анимация .45s, approve-цвета, cta shadow `#ffba6633`
    - Файлы: `src/theme/themeParity.constants.ts`
    - Критерий: константы — единственный источник для паритет-теста 2.4; каждая строка трассируема к правилу CSS эталона
    - _Requirements: 6.3, 4.1_
  - [ ] 2.3 Создать `src/theme/capsule.effects.ts`
    - `CapsuleGlobalEffects` (GlobalStyles из @mui/material): keyframes `capsule-ln` / `capsule-blink`; класс `capsule-console-tilt` (perspective(1200px) rotateY(-4deg) rotateX(1.5deg), hover none, transition .6s); approve-панель (dashed #ffba6655, bg #1a1509, mono .8rem, radius 12); фон body radial-gradient через CssBaseline sx; `@media (prefers-reduced-motion: reduce)` — отключение анимаций/переходов (grid и layout сохраняются)
    - Экспортировать `useCapsuleReducedMotion()` (обёртка над `useReducedMotion` MUI; matchMedia только в эффекте — SSR-инвариант)
    - Файлы: `src/theme/capsule.effects.ts`
    - Критерий: `tsc` проходит; GlobalStyles-инъекция не обращается к window в первом рендере
    - _Requirements: 4.4, 4.5, 7.3_
  - [ ]* 2.4 Unit-тест паритета темы
    - `src/theme/__tests__/themeParity.test.ts`: сверка `capsuleTheme` (palette/typography/shape/transitions/components) с `themeParity.constants.ts`; сверка CSS-строк effects (grid 56px, tilt, keyframes) с эталонными значениями
    - Критерий: `yarn test --run src/theme` зелёный; расхождение константы валит тест
    - _Requirements: 4.1–4.5, 6.3_

- [ ] 3. Чистая логика и api-клиент
  - [ ] 3.1 Создать `src/lib/caseConsole.logic.ts`
    - Enums (правило воркспейса — никаких строковых объединений): `WorkspaceState`, `ConsolePhase`, `FeedEventKind`, `LaunchBlockReason`; константы `DEMO_MATERIALS` (mat-001/002/003 с content, факт X — только mat-003; title/content — английские), `DEMO_CASE_ID`
    - Чистые функции по сигнатурам design-дока: `updateSelection`, `validateLaunch`, `buildReviewRequest` (materialIds sorted, точно UI-выбор), `applyRequestedMaterial`, `buildSummaryViewModel`, `buildFeedLines`, `reduceWorkspaceState` (+ тип `WorkspaceEvent`)
    - Файлы: `src/lib/caseConsole.logic.ts`
    - Критерий: `tsc` проходит; ни одного обращения к DOM/React в модуле
    - _Requirements: 2.1, 2.2, 2.4, 2.6, 3.1–3.7, 5.1–5.3_
  - [ ] 3.2 Создать `src/api/caseReviewApi.ts`
    - DTO `CaseReviewRequestDto` / `CaseSummaryDto` / discriminated `CaseReviewResult` (ok | bad-request | failure — по enum-паттерну `kind`); `postCaseReview(request, signal?)`: fetch `'/cases/review'`, JSON-headers, `credentials: 'same-origin'`, AbortSignal-таймаут; 200 → ok (защитный JSON-parse, невалидный JSON ⇒ failure), 400 → bad-request (`{error}`), прочее/TypeError → failure
    - Файлы: `src/api/caseReviewApi.ts`
    - Критерий: `tsc` проходит; модуль не импортирует серверный код/@aws-sdk
    - _Requirements: 2.2, 3.4, 3.5, 7.4_
  - [ ]* 3.3 Property-тест UI-P1 (выбор ↔ запрос)
    - `src/lib/__tests__/caseConsole.logic.property.test.ts`, fast-check ≥100 runs, тег `Feature: capsule-case-review-ui, Property 1`
    - **Property 1: Выбор ↔ запрос (UI-P1)**
    - **Validates: Requirements 2.1, 2.2, 2.4, 2.5, 5.1**
    - Генератор подмножеств DEMO_MATERIALS + произвольные id: (a) materialIds тела == UI-выбор (множественно, sorted); (b) toggle дважды = исходное множество; (c) applyRequestedMaterial монотонно расширяет
  - [ ]* 3.4 Property-тест UI-P2 (provenance отображения)
    - Тот же файл (append), fast-check ≥100 runs, тег `Feature: capsule-case-review-ui, Property 2`
    - **Property 2: Provenance отображения (UI-P2)**
    - **Validates: Requirements 1.3, 2.3, 5.2**
    - Генератор случайных CaseSummary: каждый factBlock имеет непустой sourceId; sourceKnown ⇔ sourceId ∈ lastRequestMaterialIds
  - [ ]* 3.5 Property-тест UI-P3 (unconfirmed ⇒ requested)
    - Тот же файл (append), fast-check ≥100 runs, тег `Feature: capsule-case-review-ui, Property 3`
    - **Property 3: Unconfirmed ⇒ requested (UI-P3)**
    - **Validates: Requirements 1.3, 3.6, 5.3**
    - Каждый unconfirmed-блок с reason; при непустом requested связка requested-материала присоединена к unconfirmed-блоку
  - [ ]* 3.6 Property-тест P4 (state machine + валидация запуска)
    - Тот же файл (append), fast-check ≥100 runs, тег `Feature: capsule-case-review-ui, Property 4`
    - **Property 4: State machine и валидация**
    - **Validates: Requirements 2.6, 3.1–3.5**
    - Генератор последовательностей WorkspaceEvent: только допустимые переходы; whitespace-сообщение/пустой выбор ⇒ `validateLaunch` блокирует
  - [ ]* 3.7 Unit round-trip демо-сценария
    - `src/lib/__tests__/caseConsole.logic.test.ts`: buildReviewRequest([mat-001, mat-002]) + buildSummaryViewModel(unconfirmed факт X) + applyRequestedMaterial(mat-003) ⇒ факт X подтверждён sourceId mat-003 (AC 5.4); buildFeedLines порядок этапов
    - Критерий: `yarn test --run src/lib` зелёный
    - _Requirements: 5.4, 3.7_

- [ ] 4. Компоненты консоли
  - [ ] 4.1 Создать `src/pages/ConsolePage.tsx` (layout + state machine)
    - Sticky top-bar (brand-dot с glow, nav, runtime status «● runtime: healthy»), main-grid 1.05fr/1fr (gap clamp(24px,4vw,64px), width min(1180px,92vw), collapse <960px), footer эталона; hero-слева, Paper-консоль с tilt-классом справа
    - Владение состоянием: `workspaceState` (enum), `selectedMaterialIds: Set`, `message`, `summary`, `lastRequestMaterialIds`, `feedLines`, история `[...prev, {request, summary}]`; fetch только в обработчиках (запуск/retry/добавление); таймеры строк feed в useEffect с reduced-motion гвардом
    - Слоты под `CaseReviewPanel` / `ConsoleFeed` (панели из 4.2–4.4 подключает 4.5)
    - Файлы: `src/pages/ConsolePage.tsx`
    - Критерий: `tsc` проходит; в render нет window/Date.now/рандома
    - _Requirements: 1.1–1.5, 2.2, 3.2, 3.3, 3.7, 7.3_
  - [ ] 4.2 Создать `src/components/case/CaseReviewPanel.tsx`
    - Селектор материалов (чипы mat-001/002/003 с selected-состоянием), multiline-TextField обращения (mono), кнопка запуска "Run review" (variant cta; disabled при running/пустом выборе), инлайн-подсказка LaunchBlockReason при невалидном запуске (запрос не отправляется); все UI-тексты — английские (словарь из эталона `public/website/index.html`: "Run review", "Add material", "Loading…", "Review complete", "Request failed")
    - Файлы: `src/components/case/CaseReviewPanel.tsx`
    - Критерий: `tsc`; клик по чипу → `updateSelection` (Req 2.1)
    - _Requirements: 1.1, 1.2, 2.1, 2.6, 3.1, 3.2_
  - [ ] 4.3 Создать `src/components/case/SummaryPanel.tsx`
    - View-model из `buildSummaryViewModel`: факты + чип sourceId + expandable-контент из DEMO-констант; unconfirmed (warn-стиль + reason + связанный requested); requested-блоки с кнопкой "Add material" → `onAddMaterial(materialId)` (расширяет выбор + повторный разбор); UI-тексты — английские (заголовки секций "Facts" / "Unconfirmed" / "Requested materials", кнопка "Add material")
    - Файлы: `src/components/case/SummaryPanel.tsx`
    - Критерий: `tsc`; unconfirmed-факт всегда рендерится с возможным действием при непустом requested
    - _Requirements: 1.3, 2.3, 2.4, 2.5, 3.6, 5.2, 5.3_
  - [ ] 4.4 Создать `src/components/case/ConsoleFeed.tsx`
    - Live-feed mono: строки из `buildFeedLines`, анимация `capsule-ln` (таймер в useEffect, гвард reduced-motion), мигающий курсор на последней строке в running, approve-панель "⚠ action requires human approval" при unconfirmed>0, status-bar, LinearProgress в running, error-Alert с retry; feed-строки и статусы — английские, словарь из эталона (`context in`, `policy`, `agent`, `guard`, `human`, `● runtime: healthy`, "Loading…", "Review complete", "Request failed", "Approve")
    - Файлы: `src/components/case/ConsoleFeed.tsx`
    - Критерий: `tsc`; нет обращений к window в render
    - _Requirements: 1.4, 3.2, 3.5, 4.4_
  - [ ] 4.5 Собрать панели в ConsolePage (wiring)
    - Подключить CaseReviewPanel (левая колонка), ConsoleFeed + SummaryPanel (правая консоль: feed над сводкой), обработчики onAddMaterial/onLaunch/onRetry через `postCaseReview` + `reduceWorkspaceState`; approve-действие из ConsoleFeed вызывает тот же onAddMaterial
    - Файлы: `src/pages/ConsolePage.tsx` (модификация)
    - Критерий: `tsc`; полный поток запуск → сводка → добавление → повторный разбор работает при ручном smoke (`yarn dev` — запускать вручную, не в agent-сессии)
    - _Requirements: 1.1–1.5, 2.1–2.5, 3.1–3.7, 5.4_

- [ ] 5. Интеграция в приложение
  - [ ] 5.1 Добавить роут `/console` в `src/routes.tsx`
    - `{ path: '/console', id: 'console', Component: ConsolePage }` в children корневого роута; HomePage на `/` — заглушка со ссылкой на `/console`
    - Файлы: `src/routes.tsx` (модификация)
    - Критерий: `/console` рендерит консоль, `/` — заглушку
    - _Requirements: 1.1, 7.1_
  - [ ] 5.2 Подключить ThemeProvider в `src/App.tsx`
    - `<RuntimeAppServer><ThemeProvider theme={capsuleTheme}><CssBaseline /><CapsuleGlobalEffects /><RuntimeRouterProvider router={router} /></ThemeProvider></RuntimeAppServer>`; фон-градиент через CssBaseline sx
    - Файлы: `src/App.tsx` (модификация)
    - Критерий: `tsc`; SSR-рендер (первый рендер) не обращается к window; тема применяется ко всем роутам
    - _Requirements: 4.1, 4.4, 7.3_

- [ ] 6. Checkpoint — тесты логики и темы зелёные
  - `yarn test --run` (unit + PBT + themeParity) зелёный; `tsc --noEmit` (или build-тайпчек) без ошибок; при вопросах — спросить пользователя
  - _Requirements: 5.1–5.4, 6.3_

- [ ] 7. RTL-сценарий приёмки Req 6 (мок fetch)
  - [ ]* 7.1 Сценарий через UI
    - `src/pages/__tests__/ConsolePage.test.tsx` (мок глобального fetch, jsdom): выбор mat-001+mat-002 (без mat-003) → ввод обращения → запуск → assert POST-тело {caseId, message, materialIds:[mat-001,mat-002]} → сводка: факты с чипами двух материалов, факт X в unconfirmed с requested mat-003 (warn) → клик "Add material" → assert второго POST с materialIds:[mat-001,mat-002,mat-003] → факт X в facts с чипом mat-003 (AC 6.1, 6.2, 5.4); тестовые данные — английские
    - Состояния: idle (кнопка disabled без выбора), loading (LinearProgress, кнопка disabled), 400 → Alert с текстом {error}, 500/сеть → сообщение + retry
    - SSR-smoke: `renderToString(<ConsolePage …/>)` вне jsdom-окна не падает
    - Критерий: `yarn test --run` зелёный, все assert'ы сценария проходят
    - _Requirements: 6.1, 6.2, 2.2, 3.1–3.5, 5.4, 7.3_

- [ ] 8. Сборка и инварианты бандла
  - `yarn build`; проверить размер браузерного бандла <500KB gzip (артефакт build-вывода); grep-инвариант: в `src/api`, `src/pages`, `src/components`, `src/lib`, `src/theme` нет импортов `@aws-sdk/*` и `src/services/*`; SSR: первый рендер без window (код-ревью + SSR-smoke из 7.1)
  - Критерий: build успешен; размер <500KB gzip; grep-инвариант чист
  - _Requirements: 7.2, 7.3, 7.4_

- [ ]* 9. (Вне 2-часового окна) Деплой
  - `yarn deploy:dev` после ручной проверки; API Gateway уже маршрутизирует SPA; при необходимости dev-прокси `/cases/review` → ai-сервис через существующий runtime-механизм
  - _Requirements: 7.1_

## Notes

- **Language mandate: All implementation artifacts MUST be in English (code, comments, UI copy, feed lines, test data, commit messages). UI must contain no Russian text. Spec narrative remains Russian.**
- Задачи с `*` — опциональные (не реализуются агентом автоматически); 3.3–3.7 и 7.1 помечены `*`, но сценарий приёмки Req 6 фактически требует их выполнения для валидации — пропускать только при нехватке окна.
- Все property-тесты пишутся в один файл `caseConsole.logic.property.test.ts` — поэтому 3.3–3.6 разнесены по разным волнам dependency graph (конфликт записи одного файла).
- Тест-инфраструктуры в проекте нет — задача 1 устанавливает её (vitest + jsdom + fast-check + RTL), это отклонение от «без новых библиотек» (Req 7.5) только в devDependencies, принято осознанно: без неё свойства UI-P1..UI-P3 и RTL-приёмка невыполнимы.
- Каждая задача ссылается на конкретные AC requirements; property-задачи аннотированы номером свойства и требованиями, которые проверяют.
- Ручные smoke-проверки (`yarn dev`) выполняет пользователь; агент проверяет поведение через RTL-тесты.
- Деплой (задача 9) — вне 2-часового окна, выполняется по явному запросу.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2", "3.1", "3.2"] },
    { "id": 2, "tasks": ["2.3", "2.4", "3.3", "4.2", "4.3", "4.4"] },
    { "id": 3, "tasks": ["3.4", "4.1"] },
    { "id": 4, "tasks": ["3.5", "4.5"] },
    { "id": 5, "tasks": ["3.6", "5.1", "5.2"] },
    { "id": 6, "tasks": ["3.7"] },
    { "id": 7, "tasks": ["6"] },
    { "id": 8, "tasks": ["7.1"] },
    { "id": 9, "tasks": ["8"] },
    { "id": 10, "tasks": ["9"] }
  ]
}
```
