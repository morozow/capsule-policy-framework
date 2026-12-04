# Design Document: capsule-bounded-case-review

## Overview

Реализация Capsule — policy-bounded разбора клиентского обращения — как **новый Lambda-хендлер** `POST /cases/review` рядом с существующим `POST /chat`. Существующий `/chat` не меняется (сохраняется для сравнения «до/после» в демонстрации).

Ядро дизайна — **Explicit Data Boundary** применяется ДО вызова BedrockService.invoke как чистая, не зависящая от AWS функция `buildBoundedContext` в новом модуле `src/services/case-boundary.service.ts`. Вся гарантия P1 (boundary isolation) проверяема без AWS: чистая функция принимает selected materialIds, retrieved docs, history по caseId и возвращает точно определённый model input (system prompt + messages + context docs). BedrockService расширяется методом `invokeCaseReview`, который принимает уже собранный контекст и опциональный интерсептор `onModelInput` для model input inspection (Req 7).

Выбранная форма (обоснование):

- **Новый хендлер, а не модификация /chat** — разные контракты (CaseSummary vs ChatResponse), разные ключи памяти, разные системные промпты; сохранение /chat даёт сравнительную демонстрацию «неграницы» и «границы».
- **Boundary как чистый модуль** — PBT-тестируемость P1/P4 без моков AWS, нулевая стоимость итераций fast-check.
- **Двойная защита поиска** — query-level term-фильтр `metadata.materialId` (минимизация утечки на стороне OpenSearch) + post-filter allowlist в boundary-модуле (гарантия P1 независимо от индекса).
- **Реестр материалов в коде** (`MaterialRegistry` над `src/fixtures/demo-materials.ts`) — для 2-часового окна и демо-набора из 3 материалов этого достаточно; OpenSearch используется опционально при наличии endpoint, DynamoDB-история — по ключу `case:{caseId}`.
- **P2-enforcement кодом, не промптом** — модель инструктируется JSON-выходом со sourceId, но невалидные sourceId отвергаются санитайзером ответа (`sanitizeCaseSummary`): доверять модели нельзя.

Не реализовывается (вне 2-часового окна, YAGNI): UI, auth, multi-tenant, S3-загрузка документов, индексация демо-материалов в OpenSearch при деплое, миграция /chat.

## Architecture

```mermaid
sequenceDiagram
    participant C as Сотрудник (HTTP-клиент)
    participant H as caseReviewHandler
    participant R as MaterialRegistry (fixtures)
    participant M as MemoryService (DynamoDB, key case:{caseId})
    participant S as SearchService.knnForMaterials (OpenSearch, optional)
    participant B as Boundary (buildBoundedContext, чистая функция)
    participant AI as BedrockService.invokeCaseReview

    C->>H: POST /cases/review {caseId, message, materialIds}
    H->>R: validateMaterialIds(materialIds)
    R-->>H: ok / 400 (empty | unknown id)
    H->>M: get(case:{caseId})
    M-->>H: ConversationMessage[] (только данное поручение)
    H->>S: knnForMaterials(message, 5, materialIds)
    S-->>H: RelevantDocument[] ([] при недоступности — graceful)
    Note over S,B: даже если индекс вернул лишнее — post-filter в boundary
    H->>B: buildBoundedContext({caseId, message, materialIds, retrievedDocs, history, materials})
    B-->>H: {contextDocs, systemPrompt, messages} + ModelInput
    H->>AI: invokeCaseReview(bounded, onModelInput?)
    AI-->>H: raw JSON
    H->>H: sanitizeCaseSummary(raw, materialIds) — P2 enforcement
    H->>M: append(case:{caseId}, turn)
    H-->>C: 200 CaseSummary {facts, unconfirmed, requested}
```

Компонентная диаграмма (новое — сплошным, существующее — курсивом):

```mermaid
flowchart LR
    subgraph New["Новые модули"]
        REQ["case-review.handlers.ts<br/>POST /cases/review"]
        REG["MaterialRegistry<br/>(demo-materials.ts)"]
        BND["case-boundary.service.ts<br/>buildBoundedContext | filterRetrievedContext | sanitizeCaseSummary"]
        TYP["case-review.types.ts"]
    end
    subgraph Existing["Существующие (расширяются)"
    ]
        MEM["MemoryService"]
        SRCH["SearchService<br/>+ knnForMaterials"]
        BED["BedrockService<br/>+ invokeCaseReview"]
        TIES["ai.ties.ts<br/>+ caseReviewHandler registration"]
    end
    REQ --> REG & MEM & SRCH & BND
    BND --> TYP
    REQ --> BED
    BND -.->|ModelInput capture| REQ
```

### Порядок операций (Req 2.1 — граница ДО invoke)

`validate → memory.get(case) → search.knnForMaterials → buildBoundedContext → bedrock.invokeCaseReview → sanitize → memory.append`. Никаких обращений к данным после buildBoundedContext, кроме invoke с уже зафиксированным input.

## Components and Interfaces

### 1. Хендлер: `src/handlers/case-review.handlers.ts`

```typescript
type CaseReviewTies = {
    bedrock: BedrockService;
    memory: MemoryService;
    search: SearchService;
    materials: MaterialRegistry;
};

export const caseReviewHandler: LambdaDefinition<CaseReviewTies> = {
    id: 'case-review',
    ties: { bedrock: BedrockService, memory: MemoryService, search: SearchService, materials: MaterialRegistry },
    handler: async (event: LambdaEvent<CaseReviewTies>): Promise<APIGatewayProxyResult> => { ... },
    http: { method: 'POST', path: '/cases/review', auth: 'none', cors: true },
};
```

Поток хендлера (см. sequence diagram): parse body → валидация (400-кейсы из Req 1) → сборка границы → invoke → sanitize → append → 200 CaseSummary. Валидация и 400-ответы — в чистой функции `validateCaseReviewRequest(body, registry)` внутри boundary-модуля (тестируемо PBT), хендлер только мапит результат в HTTP.

### 2. Boundary-модуль: `src/services/case-boundary.service.ts` (чистые функции, без AWS-импортов)

```typescript
/** Валидация запроса; возврат ошибок в формате, пригодном для 400. */
export function validateCaseReviewRequest(
    body: unknown,
    registry: MaterialRegistry,
): { ok: true; request: CaseReviewRequest } | { ok: false; status: 400; error: string };

/** Allowlist-фильтр retrieved docs (Req 2.2): только metadata.materialId ∈ selected. */
export function filterRetrievedContext(
    retrievedDocs: RelevantDocument[],
    selectedMaterialIds: string[],
): RelevantDocument[];

/**
 * Сборка model input ДО вызова модели (Req 2.1).
 * Контекст = отфильтрованные retrieved docs; если OpenSearch недоступен (docs = []),
 * контекст строится напрямую из content выбранных материалов реестра (allowlist = выбор).
 * System prompt содержит: инструкцию JSON-выхода CaseSummary, правило
 * "sourceId только из перечисленных materialId", материалы с их id.
 */
export function buildBoundedContext(input: BoundedContextInput): BoundedModelInput;

/**
 * P2-enforcement (Req 4.3, 4.4): факты с sourceId ∉ selected перемещаются в unconfirmed
 * с reason 'sourceId not in selected materials'; requested[] валидируется на ∈ registry.
 */
export function sanitizeCaseSummary(raw: unknown, selectedMaterialIds: string[], registry: MaterialRegistry): CaseSummary;
```

`BoundedContextInput = { caseId, message, selectedMaterialIds, selectedMaterials: MaterialRecord[], retrievedDocs, history }`. `MaterialRegistry` передаётся как объект данных (`{ materials: MaterialRecord[], has(id), get(id), list() }`) — чистые функции не держат внешнего состояния.

### 3. Реестр: `src/fixtures/demo-materials.ts` + `MaterialRegistry` (в `src/services/material-registry.service.ts`)

```typescript
export interface MaterialRecord {
    materialId: string;   // 'mat-001' | 'mat-002' | 'mat-003'
    title: string;
    content: string;
    metadata: { materialId: string; source: string; indexedAt?: string };
}
```

Демо-набор (Req 8.1): обращение клиента (сумма/дата, английский текст) в `case`-prompt хендлера; mat-001 — заявление клиента (`title: "Customer claim statement"`), mat-002 — переписка с поддержкой (`title: "Support correspondence"`), mat-003 — выписка по платежу (`title: "Payment statement"`), **только** mat-003 подтверждает факт X (точную сумму, английская формулировка, напр. `"The exact disputed transaction amount"`). `MaterialRegistry` — тонкий класс над константным массивом, реализует `has/get/list`, конструктор принимает материалы (по умолчанию — демо-набор) — это делает его injectable для тестов.

### 4. SearchService: расширение `knnForMaterials`

```typescript
async knnForMaterials(query: string, k: number, materialIds: string[]): Promise<RelevantDocument[]>
```

Тот же bool-запрос, плюс `filter: [{ terms: { 'metadata.materialId': materialIds } }]`. Недоступен endpoint / ошибка → `[]` (существующий graceful-паттерн). Post-filter в boundary остаётся как вторая линия.

### 5. MemoryService: без изменений кода, новый ключ

Используются существующие `get/append` с ключом `case:{caseId}` (функция `caseMemoryKey(caseId)` в boundary-модуле). История чатов (sessionId) не пересекается с этим пространством ключей; сообщения других кейсов недоступны через данный ключ (Req 3.3).

### 6. BedrockService: метод `invokeCaseReview`

```typescript
export interface CaseReviewInvokeParams {
    bounded: BoundedModelInput;           // уже собранная граница — сервис ничего не достаёт сам
    onModelInput?: (input: CapturedModelInput) => void;  // Req 7: model input inspection
}
async invokeCaseReview(params: CaseReviewInvokeParams): Promise<string>; // raw JSON-текст
```

Реализация: `formatPrompt` НЕ переиспользуется; тело запроса к Bedrock строится из `bounded.systemPrompt` + `bounded.messages` (anthropic_messages формат уже в BoundedModelInput). `onModelInput` вызывается с `{ systemPrompt, messages, contextDocs }` непосредственно перед отправкой. Ответ — текст, парсинг JSON выполняет `sanitizeCaseSummary`.

### 7. Регистрация

`src/ties/ai.ties.ts`: в `register` добавляется `materials: { target: MaterialRegistry, deps: [] }`; в бочку микросервиса (`src/routes.tsx` / точка сборки) добавляется `caseReviewHandler` в массив lambdas. `cdk/lib/ai-stack.ts` — без изменений (Lambda строится из определений).

## Data Models

Новые типы размещаются в `src/types/case-review.types.ts`:

```typescript
export interface CaseReviewRequest {
    caseId: string;
    message: string;          // текст обращения / инструкции разбора
    materialIds: string[];    // allowlist, ≥1, все ∈ реестр
}

export interface Fact { fact: string; sourceId: string; }
export interface Unconfirmed { fact: string; reason: string; }
export interface Requested { materialId: string; materialTitle: string; why: string; }

export interface CaseSummary {
    caseId: string;
    facts: Fact[];            // sourceId ∈ selected (P2, enforced by sanitizeCaseSummary)
    unconfirmed: Unconfirmed[];
    requested: Requested[];   // materialId ∈ registry \ selected
    timestamp: string;
}

/** Точный вход модели, захваченный ДО отправки (Req 7). */
export interface CapturedModelInput {
    systemPrompt: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    contextDocs: Array<{ materialId: string; content: string }>;
}

export interface BoundedModelInput {
    systemPrompt: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    contextDocs: Array<{ materialId: string; content: string }>;
}

export interface CaseReviewResponse extends CaseSummary { }
```

`BoundedModelInput` и `CapturedModelInput` структурно совпадают — захват и есть передаваемый вход; дублирование типов сохраняет семантику «инспекция отдельна от сборки» (Req 7.3: capture достаточен для машинной проверки P1 поиском подстрок по всем трём полям).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Все свойства реализуются на чистых функциях boundary-модуля + на хендлере с моками сервисов (fast-check, ≥100 runs). Источник свойств — prework-анализ AC; после reflection объединены пересекающиеся критерии (2.2 вошло в P-Filter, 3.x — в P-CaseHistory, 5.4/8.x — пример-тесты).

### Property 1: Boundary isolation (P1)

*For any* selectedMaterialIds (любое непустое подмножество реестра), *any* retrievedDocs (включая документы с внешними materialId) и *any* history — содержимое каждого out-of-scope материала (материал реестра не в selected и произвольный внешний документ) не появляется как подстрока ни в `systemPrompt`, ни в `messages`, ни в `contextDocs` захваченного model input.

**Validates: Requirements 2.2, 2.4, 2.5, 7.2, 7.3**

### Property 2: Provenance (P2)

*For any* raw-ответа модели (в т.ч. с sourceId ∉ selected) — после `sanitizeCaseSummary` каждый факт в `facts[].sourceId` принадлежит selectedMaterialIds; факт с невалидным sourceId отсутствует в facts.

**Validates: Requirements 4.2, 4.3, 4.4**

### Property 3: Requested validity (P3, код-часть)

*For any* raw-ответа модели и *any* selectedMaterialIds — каждый элемент `requested[]` в санитизированном summary ссылается на материал из реестра, не входящий в selected (никаких несуществующих или уже выбранных материалов).

**Validates: Requirements 5.2, 5.3**

### Property 4: Composition change / детерминизм (P4)

*For any* входа сборки — `buildBoundedContext` детерминирован (повторный вызов даёт структурно равный model input); *для любых* selected1 ⊆ selected2 — contextDocs(selected1) ⊆ contextDocs(selected2) (расширение состава расширяет границу, ничего не исчезает и не появляется «само»).

**Validates: Requirements 6.1, 6.3, 6.4**

### Property 5: Валидация запроса

*For any* списка materialIds — запрос принят iff список непуст и все id ∈ реестр; *для любого* неизвестного id ответ содержит этот id; *для любого* пустого/отсутствующего списка — ошибка "materialIds is required".

**Validates: Requirements 1.1, 1.2, 1.3**

### Property 6: Case-keyed history

*For any* caseId и *любых* историй нескольких кейсов — история, передаваемая в model input, есть в точности история ключа `case:{caseId}`; при пустой истории разбор начинается с пустой.

**Validates: Requirements 3.1, 3.2, 3.3**

### Property 7: Allowlist-фильтр

*For any* retrievedDocs и selectedMaterialIds — `filterRetrievedContext` возвращает только документы с `metadata.materialId ∈ selected`, сохраняя порядок и не теряя валидные документы.

**Validates: Requirements 2.2** (функция отдельно от сквозного P1)

P3-поведенческая часть (факт X в unconfirmed без 3-го материала) — детерминированный пример-тест, не свойство: зависит от мока модели.

## Error Handling

| Ситуация | Поведение |
|---|---|
| Некорректный JSON body | 400 `Invalid JSON in request body` (как в /chat) |
| materialIds отсутствует/пуст/не массив | 400 `materialIds is required` (Req 1.2) |
| Неизвестный materialId | 400 `Unknown materialId: {id}` (Req 1.3) |
| caseId/message пустые | 400, аналогично /chat-валидации |
| OpenSearch недоступен/ошибка | retrieved docs = []; контекст строится напрямую из выбранных материалов реестра (Req 2.3, 9.4) |
| DynamoDB get ошибка | history = [] — разбор продолжается (9.4); append ошибка — лог, ответ 200 (история не критична для ответа) |
| Bedrock вернул не-JSON | `sanitizeCaseSummary` fallback: 200 с `unconfirmed: [{reason: 'model returned unparseable output'}]`, facts/requested пустые — модель не является точкой доверия |
| Bedrock invoke error | 500 `Internal server error` (не раскрывать детали), как в /chat |

Принцип: сбой инфраструктуры (OpenSearch/DynamoDB) деградирует, сбой модели — 500, невалидные выходные данные модели — никогда не попадают в facts (P2 enforcement кодом).

## Testing Strategy

**Двойной подход**: property-тесты (fast-check, min 100 runs, тег `**Feature: capsule-bounded-case-review, Property {N}: {text}**`) на чистых функциях; пример-тесты на хендлер-оркестрацию и демо-сценарий; smoke — сборка/cdk synth.

Файлы тестов (new):
- `src/handlers/__tests__/case-review.boundary.property.test.ts` — Properties 1–7 на чистых функциях + валидация запроса; генераторы: `materialIdsArb` (подмножества реестра), `retrievedDocsArb` (metadata.materialId из пула известных/случайных), `historyArb` (переиспользуется из chat-теста), `rawSummaryArb` (сырые ответы модели с произвольными sourceId, битым JSON, отсутствующими полями).
- `src/handlers/__tests__/case-review.handlers.property.test.ts` — сквозной хендлер с моками (MockBedrockService с `invokeCaseReview` + захват `onModelInput`; MockMemoryService; MockSearchService с `knnForMaterials`): порядок validate→get→knnForMaterials→invoke→append, ключ `case:{caseId}`, graceful degradation, 400-кейсы.
- `src/handlers/__tests__/case-review.demo.test.ts` — сценарий Req 8: выбор 2 материалов → детерминированный мок-ответ модели (unconfirmed + requested mat-003), model input inspection: content mat-003 отсутствует; расширение до 3 → мок возвращает fact с sourceId mat-003, content mat-003 присутствует в model input. Свойства P1/P2 проверены на обоих прогонах assertion-ами.

PBT не применяется к: CDK-стеку (snapshot/smoke — `cdk synth`), UI (не трогаем), AWS-сервисам сами по себе (интеграционно недоступны в окне; проверяются моками).

Unit-баланс: пример-тесты только на порядок операций, 400-кейсы, graceful degradation и демо — всё остальное покрывают свойства.

## Файлы: создать / изменить

**Создать** (порядок = порядок реализации):
1. `src/types/case-review.types.ts` — контракты.
2. `src/fixtures/demo-materials.ts` — 3 материала + факт X в mat-003.
3. `src/services/material-registry.service.ts` — MaterialRegistry.
4. `src/services/case-boundary.service.ts` — validate/filter/buildBoundedContext/sanitizeCaseSummary/caseMemoryKey.
5. `src/handlers/case-review.handlers.ts` — LambdaDefinition.
6. Тесты (3 файла выше).

**Изменить**:
- `src/services/search.service.ts` — + `knnForMaterials` (term-фильтр).
- `src/services/bedrock.service.ts` — + `invokeCaseReview(params)` с `onModelInput`.
- `src/ties/ai.ties.ts` — + `materials: MaterialRegistry` в register; + export caseReviewHandler ties-тип.
- Точка сборки микросервиса (где регистрируются lambdas — см. `src/routes.tsx`/runtime.config) — добавить `caseReviewHandler`.

**Не трогать**: `chat.handlers.ts`, `memory.service.ts`, `App.tsx`, `cdk/*`.

## Риски и компромиссы

- **Модель может указать sourceId не из selected** → mitigated: `sanitizeCaseSummary` (P2) — доверие к промпту не предполагается.
- **Модель может процитировать внешний документ, «вспомнив» его** → нет: без документа в model input у модели нет его содержимого; проверяется P1 на захваченном input. Остаточный риск — галлюцинация совпадающего текста — вне контракта (не leak, выдумка).
- **JSON-выход модели** → fallback на unconfirmed-заглушку, никогда 500 из-за формата.
- **Реестр в коде, не в БД** → демо-набор статичен; для 2-часового окна это правильно; масштабирование реестра — вне объёма (Req 9.3).
- **OpenSearch без индексированных демо-материалов** → контекст строится из реестра напрямую; knnForMaterials используется при наличии endpoint — двойной путь сознателен (демо локально, RAG при задеплоенном индексе).
- **Оба boundary-уровня (query-фильтр + post-filter)** — небольшая избыточность, оправдана: query-фильтр минимизирует утечку, post-filter гарантирует P1 независимо от состояния индекса.

## NFR-проверки (Req 9)

- **Language mandate (Req 9.5)**: все артефакты реализации — только английский: код, идентификаторы, комментарии/JSDoc, API error messages, commit messages, README-дополнения. Тексты фикстур mat-001..003 (title, content, обращение клиента, факт X) — английские строки. CaseSummary-поля (fact, reason, why, materialTitle) — английские строки. Тестовые тексты, теги тестов и комментарии — английские. Русский остаётся только в нарративе спеки.
- AWS SDK v3 modular — только существующие импорты `@aws-sdk/*`; новых AWS-клиентов нет. Проверка: tsc + инспекция импортов.
- LambdaDefinition-канон, object-based ties — новый хендлер следует паттерну chat.handlers.ts.
- Bundle <10MB — добавка ~десятки строк чистого кода, риск нулевой; проверка `cdk synth`/build после реализации.
- 2-часовое окно — объём: ~5 новых файлов, 3 малых расширения сервисов, 3 тестовых файла; без UI/auth/IaC-изменений.
- Graceful degradation — свойства/пример-тесты на недоступность OpenSearch и DynamoDB (моки).
