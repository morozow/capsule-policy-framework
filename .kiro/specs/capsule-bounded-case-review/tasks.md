# Implementation Plan: capsule-bounded-case-review

## Overview

Реализация Capsule — policy-bounded разбора клиентского обращения — как нового Lambda-хендлера `POST /cases/review` рядом с существующим `POST /chat`. Порядок зависимостей: контракты и демо-фикстуры → реестр материалов → чистый boundary-модуль (валидация, allowlist-фильтр, сборка model input, санитайзер ответа) с property-тестами на чистых функциях → расширения SearchService/BedrockService → хендлер, ties и регистрация → сквозной handler property-тест (Property 1 на захваченном model input) → демо-сценарий Req 8 → сборка и NFR-проверки. Объём строго в окно ~2 часа: без UI, auth, multi-tenant, индексации демо-материалов, миграции /chat. Точка регистрации lambdas подтверждена по кодовой базе: `src/index.tsx`, массив `lambdas` определения микросервиса (не `src/routes.tsx` — там только React-роуты).

Все property-тесты используют fast-check, min 100 runs, тег в стиле существующего `src/handlers/__tests__/chat.handlers.property.test.ts`: `**Feature: capsule-bounded-case-review, Property {N}: {title}**`.

## Tasks

- [x] 1. Set up contracts, demo fixture, and material registry
  - [x] 1.1 Create `src/types/case-review.types.ts`
    - Define `CaseReviewRequest`, `Fact`, `Unconfirmed`, `Requested`, `CaseSummary`, `CapturedModelInput`, `BoundedModelInput`, `CaseReviewResponse` exactly per design §Data Models
    - `_Requirements: 1.1, 4.1, 7.1 (контракты для всех последующих задач)_
  - [x] 1.2 Create `src/fixtures/demo-materials.ts`
    - Три материала `mat-001` (заявление клиента), `mat-002` (переписка с поддержкой), `mat-003` (выписка по платежу); факт X (точная сумма) подтверждается **только** mat-003; обращение клиента (сумма/дата) — в виде константы case-промпта для хендлера. Весь контент материалов (title, content, текст обращения, формулировка факта X) — на английском языке (Req 9.5; примерные значения: `title: "Customer claim statement"` / `"Support correspondence"` / `"Payment statement"`, факт X: `"The exact disputed transaction amount"`)
    - Каждый материал: `{ materialId, title, content, metadata: { materialId, source } }`
    - Completion criteria: экспортируемый массив из 3 записей с уникальными materialId; content mat-003 содержит уникальную подстроку факта X (для substring-проверок P1)
    - `_Requirements: 1.4, 8.1_
  - [x] 1.3 Create `src/services/material-registry.service.ts`
    - Класс `MaterialRegistry` с `has(id)`, `get(id)`, `list()` над переданным массивом материалов (по умолчанию — демо-набор из 1.2); конструктор injectable для тестов
    - Completion criteria: `list()` возвращает 3 материала; `has('mat-003') === true`, `has('mat-004') === false`
    - `_Requirements: 1.3, 1.4_

- [x] 2. Implement boundary module (pure functions, no AWS imports)
  - [x] 2.1 Implement `validateCaseReviewRequest` + `caseMemoryKey`
    - В `src/services/case-boundary.service.ts`: валидация body (caseId, message, materialIds непустой массив, все id ∈ registry) с результатом `{ok:true, request}` | `{ok:false, status:400, error}`; `caseMemoryKey(caseId)` → `` `case:${caseId}` ``
    - Ошибки: "materialIds is required" (отсутствует/пуст/не массив); `Unknown materialId: {id}`
    - Completion criteria: чистая функция без AWS-импортов; все кейсы из design §Error Handling покрыты сигнатурой
    - `_Requirements: 1.1, 1.2, 1.3, 3.3_
  - [x] 2.2 Implement `filterRetrievedContext`
    - В `src/services/case-boundary.service.ts`: возвращает только документы с `metadata.materialId ∈ selectedMaterialIds`, сохраняя порядок
    - Completion criteria: документ с внешним materialId отфильтрован; порядок валидных документов сохранён
    - `_Requirements: 2.2, 2.4_
  - [x] 2.3 Implement `buildBoundedContext`
    - В `src/services/case-boundary.service.ts`: принимает `BoundedContextInput`, возвращает `BoundedModelInput` (systemPrompt + messages + contextDocs); если retrievedDocs пуст (OpenSearch недоступен) — контекст строится напрямую из content выбранных материалов реестра; system prompt содержит инструкцию JSON-выхода CaseSummary, правило "sourceId только из перечисленных materialId" и список id материалов
    - Completion criteria: детерминированная чистая функция; в contextDocs попадают только выбранные материалы (union реестра и отфильтрованных docs); history только данного поручения передаётся в messages
    - `_Requirements: 2.1, 2.3, 2.5, 4.2, 6.3_
  - [x] 2.4 Implement `sanitizeCaseSummary`
    - В `src/services/case-boundary.service.ts`: парсинг raw JSON ответа модели; факты с `sourceId ∉ selected` перемещаются в `unconfirmed` с reason `'sourceId not in selected materials'`; `requested[]` валидируется на `∈ registry \ selected`; битый JSON → fallback `unconfirmed: [{reason: 'model returned unparseable output'}]`
    - Completion criteria: невалидный sourceId никогда не попадает в facts; requested не содержит несуществующих или уже выбранных материалов
    - `_Requirements: 4.3, 4.4, 5.2, 5.3_
  - [x] 2.5 Write property test for request validation
    - **Property 5: Валидация запроса**
    - В `src/handlers/__tests__/case-review.boundary.property.test.ts`; fast-check ≥100 runs; генераторы: произвольные списки id (из пула валидных/невалидных, пустые, не-массивы)
    - Accepted iff список непуст и все id ∈ реестр; unknown id присутствует в сообщении ошибки; empty/missing → "materialIds is required"
    - **Validates: Requirements 1.1, 1.2, 1.3**
  - [x] 2.6 Write property test for allowlist filter
    - **Property 7: Allowlist-фильтр**
    - В том же файле; fast-check ≥100 runs; генератор retrievedDocs (metadata.materialId из пула известных/случайных)
    - `filterRetrievedContext` возвращает только документы с materialId ∈ selected, порядок сохранён, валидные документы не потеряны
    - **Validates: Requirements 2.2**
  - [x] 2.7 Write property test for composition determinism
    - **Property 4: Composition change / детерминизм**
    - В том же файле; fast-check ≥100 runs; генератор подмножеств реестра (selected1 ⊆ selected2)
    - `buildBoundedContext` детерминирован (повторный вызов — структурно равный input); contextDocs(selected1) ⊆ contextDocs(selected2)
    - **Validates: Requirements 6.1, 6.3, 6.4**
  - [x] 2.8 Write property test for case-keyed history
    - **Property 6: Case-keyed history**
    - В том же файле; fast-check ≥100 runs; генератор историй нескольких кейсов
    - history в model input есть в точности история ключа `case:{caseId}`; при пустой истории разбор начинается с пустой; сообщения других кейсов отсутствуют
    - **Validates: Requirements 3.1, 3.2, 3.3**
  - [x] 2.9 Write property test for provenance enforcement
    - **Property 2: Provenance (P2)**
    - В том же файле; fast-check ≥100 runs; генератор rawSummaryArb (произвольные sourceId, битый JSON, отсутствующие поля)
    - После `sanitizeCaseSummary` каждый `facts[].sourceId` ∈ selected; факт с невалидным sourceId отсутствует в facts (перемещён в unconfirmed)
    - **Validates: Requirements 4.2, 4.3, 4.4**
  - [x] 2.10 Write property test for requested validity
    - **Property 3: Requested validity**
    - В том же файле; fast-check ≥100 runs
    - Каждый элемент `requested[]` ссылается на материал реестра, не входящий в selected; несуществующие и уже выбранные — исключены
    - **Validates: Requirements 5.2, 5.3**

- [x] 3. Checkpoint - Boundary module complete
  - Ensure all tests pass (`npx jest --run src/handlers/__tests__/case-review.boundary.property.test.ts`), ask the user if questions arise.

- [x] 4. Extend existing services
  - [x] 4.1 Add `knnForMaterials` to `src/services/search.service.ts`
    - Тот же bool-запрос, плюс `filter: [{ terms: { 'metadata.materialId': materialIds } }]`; ошибка/нет endpoint → `[]` (graceful, существующий паттерн)
    - Completion criteria: метод компилируется, при недоступности возвращает пустой массив, не бросает
    - `_Requirements: 2.2, 2.3, 9.4_
  - [x] 4.2 Add `invokeCaseReview` to `src/services/bedrock.service.ts`
    - `CaseReviewInvokeParams { bounded: BoundedModelInput, onModelInput?: (CapturedModelInput) => void }`; тело запроса строится из `bounded.systemPrompt` + `bounded.messages` (не переиспользовать `formatPrompt`); `onModelInput` вызывается с `{ systemPrompt, messages, contextDocs }` непосредственно перед отправкой; ответ — raw текст
    - Completion criteria: сервис ничего не достаёт сам (только переданный bounded input); интерсептор вызывается до invoke
    - `_Requirements: 2.1, 7.1, 7.3_

- [ ] 5. Implement handler, ties, and registration
  - [x] 5.1 Create `src/handlers/case-review.handlers.ts`
    - `LambdaDefinition<CaseReviewTies>` с `id: 'case-review'`, ties `{ bedrock, memory, search, materials }`, `http: { method: 'POST', path: '/cases/review', auth: 'none', cors: true }`; поток: parse body → validate (400-маппинг) → memory.get(case:{caseId}) → search.knnForMaterials → buildBoundedContext → bedrock.invokeCaseReview(bounded) → sanitizeCaseSummary → memory.append → 200 CaseSummary
    - Error handling per design: DynamoDB get ошибка → history=[], append ошибка → лог + 200; Bedrock invoke error → 500 `Internal server error`
    - Completion criteria: handler компилируется, следует канону chat.handlers.ts (object-based ties, LambdaDefinition), не модифицирует chat.handlers.ts
    - `_Requirements: 1.1, 2.1, 2.3, 3.1, 3.2, 4.1, 9.1, 9.4_
  - [x] 5.2 Register materials tie and case-review lambda
    - `src/ties/ai.ties.ts`: добавить `materials: { target: MaterialRegistry, deps: [] }` в static register (и legacy-метод); `src/index.tsx`: добавить `caseReviewHandler` в массив `lambdas` (подтверждённая точка регистрации микросервиса; `src/routes.tsx` — только React-роуты, не трогать)
    - Completion criteria: `npx tsc --noEmit` проходит; в определении микросервиса два lambda
    - `_Requirements: 9.1_
  - [ ] 5.3 Write property test for handler orchestration and boundary isolation
    - **Property 1: Boundary isolation (P1)**
    - В `src/handlers/__tests__/case-review.handlers.property.test.ts`; fast-check ≥100 runs; MockBedrockService с `invokeCaseReview` + захват через `onModelInput`; MockMemoryService; MockSearchService с `knnForMaterials`
    - P1: для любых selectedMaterialIds (вкл. 2 из 3), retrievedDocs (вкл. внешние) и history — содержимое каждого out-of-scope материала не встречается как подстрока ни в systemPrompt, ни в messages, ни в contextDocs захваченного model input
    - Плюс пример-тесты: порядок validate→get→knnForMaterials→invoke→append, ключ памяти `case:{caseId}`, 400-кейсы, graceful degradation (OpenSearch/DynamoDB недоступны)
    - **Validates: Requirements 2.2, 2.4, 2.5, 3.1, 3.3, 7.2, 7.3**

- [ ] 6. Checkpoint - Handler wired and isolated
  - Ensure all tests pass (`npx jest --run`), ask the user if questions arise.

- [ ] 7. Implement demo scenario test (Req 8)
  - [ ] 7.1 Create `src/handlers/__tests__/case-review.demo.test.ts`
    - Детерминированный мок модели; прогон 1: materialIds = [mat-001, mat-002] → сводка с фактами (sourceId ∈ выбранных) и факт X в `unconfirmed[]` (reason — английская строка, напр. `"Fact not confirmed by any selected material"`) + `requested` = mat-003 (materialTitle/why — английские строки, напр. `why: "Required to confirm the disputed transaction date"`); model input inspection: content mat-003 отсутствует во всех полях
    - Прогон 2: materialIds = [mat-001, mat-002, mat-003] → факт X в `facts[]` со `sourceId: 'mat-003'`; content mat-003 присутствует в model input
    - Оба прогона через захваченный `onModelInput`; P1/P2 assertion-проверки на обоих inputs
    - Completion criteria: тест зелёный без AWS (все сервисы — моки); сценарий воспроизводит шаги 1–5 Req 8
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 5.1, 5.4, 6.1, 6.2_

- [ ] 8. Final build and NFR validation
  - [ ] 8.1 Build and type-check
    - `npm run build` (runtime CLI: `runtime build`) + `npx tsc --noEmit`; все тесты `npx jest --run` зелёные
    - Completion criteria: build завершается без ошибок; 0 failing tests
    - _Requirements: 9.1_
  - [ ] 8.2 Verify NFR constraints
    - Инспекция импортов: только существующие `@aws-sdk/*` modular imports, новых AWS-клиентов нет; bundle Lambda <10MB (по build-выводу/cdk synth); канон LambdaDefinition + object-based ties; graceful degradation подтверждена тестами 5.3
    - Completion criteria: проверки зафиксированы, отклонений нет
    - _Requirements: 9.1, 9.2, 9.4_

- [ ] 9. Optional - AWS deployment (outside 2-hour window)
  - [ ] 9.1 Deploy to dev stage
    - `npm run deploy:dev` (runtime CLI: `runtime deploy --stage dev`); smoke-проверка POST /cases/review после деплоя
    - Опционально: вне 2-часового окна реализации; не блокирует приёмку
    - _Requirements: 9.1_

## Notes

- **Language mandate**: All implementation artifacts MUST be in English (code, comments, JSDoc, fixtures, test data, test tags, commit messages, README additions). Spec narrative remains Russian (Req 9.5).
- Tasks marked with `*` are optional and can be skipped for faster MVP (все property-тесты и деплой); exception: 7.1 (демо-тест) — core acceptance для Req 8, поэтому не помечен
- Boundary-модуль (`case-boundary.service.ts`) — чистые функции без AWS-импортов: P1/P4 проверяемы без AWS, итерации fast-check дешёвые
- Порядок операций гарантирован: граница (buildBoundedContext) фиксирует model input ДО `bedrock.invokeCaseReview` (Req 2.1)
- P2-enforcement кодом (`sanitizeCaseSummary`), не промптом: модель не является точкой доверия
- Существующий `/chat` не модифицируется — сравнительная демонстрация «до/после»
- Точка регистрации lambdas — `src/index.tsx` (массив `lambdas` определения микросервиса), подтверждено по кодовой базе; `src/routes.tsx` содержит только React-роуты
- Деплой в AWS — опционально (9.1*), вне 2-часового окна
- Каждый property-тест: fast-check, min 100 runs, тег `**Feature: capsule-bounded-case-review, Property {N}**` по конвенции `chat.handlers.property.test.ts`

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["1.3"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2"] },
    { "id": 4, "tasks": ["2.3"] },
    { "id": 5, "tasks": ["2.4"] },
    { "id": 6, "tasks": ["2.5"] },
    { "id": 7, "tasks": ["2.6"] },
    { "id": 8, "tasks": ["2.7"] },
    { "id": 9, "tasks": ["2.8"] },
    { "id": 10, "tasks": ["2.9"] },
    { "id": 11, "tasks": ["2.10"] },
    { "id": 12, "tasks": ["3"] },
    { "id": 13, "tasks": ["4.1"] },
    { "id": 14, "tasks": ["4.2"] },
    { "id": 15, "tasks": ["5.1"] },
    { "id": 16, "tasks": ["5.2"] },
    { "id": 17, "tasks": ["5.3"] },
    { "id": 18, "tasks": ["6"] },
    { "id": 19, "tasks": ["7.1"] },
    { "id": 20, "tasks": ["8.1"] },
    { "id": 21, "tasks": ["8.2"] },
    { "id": 22, "tasks": ["9.1"] }
  ]
}
```
