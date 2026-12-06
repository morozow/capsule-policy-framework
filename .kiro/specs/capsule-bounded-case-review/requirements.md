# Requirements Document

## Introduction

Capsule — политически-ограниченная рабочая капсула ИИ для разбора клиентских обращений. Первый рабочий сценарий: сотрудник задаёт поручение по одному демо-обращению, явно выбирает материалы из доступного демо-набора (3 материала), и ИИ выполняет разбор (восстановление фактов, сводка, список пробелов) строго в границах выбранных материалов. Ядро спецификации — **Explicit Data Boundary** (§4.1 PDF «Policy-Bounded AI Work Capsule»): граница применяется ДО вызова модели; no triggers, no indexing, no scanning, no shadow access. В контекст попадают только материалы из allowlist; RAG-поиск и история диалога не подмешивают внешние материалы; provenance — каждый факт сводки ссылается на источник; состав материалов меняется только явным действием сотрудника.

Реализация опирается на существующую структуру (POST /chat, ties bedrock/memory/search, DynamoDB-память, OpenSearch RAG) и ограничена демонстрационным объёмом: один сотрудник, одно обращение, три материала, окно реализации ~2 часа. Auth-провайдеры, дополнительные UI-фреймворки, multi-tenant — вне объёма (YAGNI).

Пользовательский интерфейс первого сценария (выбор материалов, запуск разбора, отображение сводки/источников/запроса материала) вынесен в связанную frontend-спецификацию `capsule-case-review-ui` (`.kiro/specs/capsule-case-review-ui/`: requirements/design/tasks; тема из public/website/index.html перенесена в React + Material UI). Бэкенд-контракт POST /cases/review — общий для обеих спек.

## Glossary

- **Capsule**: Точка интеграции в существующем чат-конвейере, которая применяет границу данных поручения перед вызовом модели.
- **Assignment (Поручение)**: Единица работы сотрудника по одному обращению; содержит caseId и явный список materialIds.
- **Material (Материал)**: Документ демо-набора, доступный сотруднику в общем рабочем пространстве; идентифицируется materialId и индексируется в OpenSearch с metadata.materialId.
- **Selected Materials**: Подмножество материалов, явно выбранное сотрудником в поручении; allowlist для сборки контекста.
- **Out-of-scope Material**: Материал из общего пространства, не входящий в selected materials; содержимое не должно попадать в model input.
- **Model Input**: Точный набор данных, передаваемых в BedrockService.invoke: system prompt, messages (история поручения), retrieved context.
- **Model Input Inspection**: Проверка входа модели (захват сконструированного промпта/сообщений) для подтверждения границы.
- **CaseSummary**: Структурированный результат разбора: facts[] (со sourceId), unconfirmed[] (пробелы), requested[] (запрашиваемые материалы).
- **Gap (Пробел)**: Факт обращения, который не подтверждён ни одним выбранным материалом; должен быть назван явно с указанием, какой материал нужен.
- **Frontend Specification (capsule-case-review-ui)**: Связанная спецификация интерфейса Boundary Console; гарантирует, что состав materialIds в запросе отражает явный выбор в UI.
- **BedrockService**: Существующий сервис вызова модели (src/services/bedrock.service.ts).
- **MemoryService**: Существующий сервис истории (DynamoDB, src/services/memory.service.ts).
- **SearchService**: Существующий RAG-сервис (OpenSearch KNN, src/services/search.service.ts).

## Requirements

### Requirement 1: Assignment с явным списком материалов

**User Story:** As a сотрудник, I want задать поручение с явным списком materialIds, so that ИИ работает только по материалам, которые я выбрал и которым поручил разбор.

#### Acceptance Criteria

1. WHEN сотрудник отправляет запрос разбора с caseId и materialIds (список из ≥1 идентификаторов), THE Capsule SHALL принять поручение и использовать materialIds как allowlist для всего конвейера разбора.
2. WHEN запрос не содержит materialIds или содержит пустой список, THE Capsule SHALL отклонить запрос с кодом 400 и сообщением "materialIds is required".
3. WHEN materialIds содержит идентификатор, отсутствующий в демо-наборе, THE Capsule SHALL отклонить запрос с кодом 400 и сообщением с указанием неизвестного идентификатора.
4. THE Capsule SHALL хранить демо-набор из трёх материалов с уникальными materialId и содержимым, доступными для проверки приёмки.

### Requirement 2: Boundary isolation — сборка контекста только из выбранных материалов

**User Story:** As a сотрудник, I want чтобы в контекст модели попадали только выбранные материалы, so that данные других клиентов и внутренние заметки не утекали в ИИ.

#### Acceptance Criteria

1. THE Capsule SHALL применять границу ДО вызова BedrockService.invoke (сборка контекста поручения до формирования model input).
2. WHEN SearchService возвращает документы, THE Capsule SHALL передавать в model input только документы, у которых metadata.materialId входит в selected materialIds (allowlist-фильтрация retrieved context).
3. WHEN SearchService недоступен, THE Capsule SHALL продолжить разбор без retrieved context (graceful degradation, пустой retrieved context) и не SHALL обращаться к каким-либо иным источникам данных.
4. FOR ALL запросов и FOR ALL документов вне selected materialIds, THE Capsule SHALL гарантировать, что содержимое внешнего документа не появляется ни в system prompt, ни в retrieved context, ни в истории сообщений model input (свойство P1, boundary isolation).
5. THE Capsule SHALL обеспечивать boundary isolation при любых selected materialIds, включая выбор 2 из 3 материалов демо-набора (третий документ — out-of-scope).

### Requirement 3: История диалога только данного поручения

**User Story:** As a сотрудник, I want чтобы история диалога содержала только переписку по данному поручению, so что материалы и сообщения других сессий не подмешивались в контекст.

#### Acceptance Criteria

1. WHEN разбор выполняется в рамках поручения caseId, THE Capsule SHALL передавать в model input только историю данного поручения (ключ памяти по caseId или эквивалентная фильтрация), а не историю всей сессии sessionId.
2. WHEN история поручения пуста, THE Capsule SHALL начать разбор с пустой историей.
3. THE MemoryService SHALL сохранять и читать историю разбора по ключу поручения так, что сообщения других поручений и сессий недоступны через ключ данного поручения.

### Requirement 4: Сводка с provenance — ссылки на источники

**User Story:** As a сотрудник, I want сводку фактов со ссылками на выбранные материалы, so that я могу проверить каждый факт по источнику.

#### Acceptance Criteria

1. WHEN разбор поручения завершён, THE Capsule SHALL вернуть структурированную сводку CaseSummary с полями facts[], unconfirmed[], requested[].
2. THE Capsule SHALL инструктировать модель (system prompt) выдавать каждый факт в facts[] с атрибутом sourceId, ссылающимся на materialId из selected materials.
3. FOR ALL фактов в facts[], sourceId SHALL принадлежать множеству selected materialIds (свойство P2, provenance).
4. THE Capsule SHALL отвергать (не выдавать как подтверждённый) любой факт, чей sourceId не входит в selected materialIds.

### Requirement 5: Маркировка неподтверждённых фактов и запрос материала

**User Story:** As a сотрудник, I want явные пометки о неподтверждённых фактах и запрос конкретного недостающего материала, so что я понимаю, каких сведений не хватает и что запросить.

#### Acceptance Criteria

1. WHEN факт обращения подтверждается только out-of-scope материалом (или ничем в границе), THE Capsule SHALL пометить этот факт в unconfirmed[] с описанием пробела (свойство P3, unconfirmed marking). Примерное значение-образец gap reason: `"Fact not confirmed by any selected material"`.
2. WHEN Capsule помечает факт как unconfirmed, THE Capsule SHALL указать в requested[] конкретный запрашиваемый материал (тип/название документа), необходимый для подтверждения. Примерные значения-образцы: `materialTitle: "Payment statement"`, `why: "Required to confirm the disputed transaction date"`.
3. THE Capsule SHALL NOT самостоятельно расширять состав материалов или запрашивать доступ к out-of-scope материалам; расширение состава возможно только явным действием сотрудника.
4. WHEN в границе выбранных материалов достаточно для подтверждения факта, THE Capsule SHALL включить факт в facts[] с sourceId, а не в unconfirmed[].

### Requirement 6: Явное расширение состава материалов

**User Story:** As a сотрудник, I want добавить материал в поручение явным действием, so that разбор покрыл ранее неподтверждённые факты.

#### Acceptance Criteria

1. WHEN сотрудник повторно отправляет запрос разбора с расширенным materialIds (добавление третьего документа), THE Capsule SHALL выполнить разбор с новым allowlist, включая ранее out-of-scope материал.
2. WHEN ранее unconfirmed факт подтверждается добавленным материалом, THE Capsule SHALL выдать этот факт в facts[] со ссылкой на materialId добавленного материала.
3. THE model input SHALL меняться только при явном изменении materialIds в запросе сотрудника (свойство P4, composition change); при неизменном составе повторный разбор использует ту же границу.
4. THE Capsule SHALL изменять состав selected materials только через явный параметр materialIds в запросе (никаких триггеров, индексации, сканирования, shadow access).

### Requirement 7: Model input inspection

**User Story:** As a проверяющий, I want захватить точный вход модели, so that подтвердить, что третий документ и его содержимое не попали в model input.

#### Acceptance Criteria

1. THE Capsule SHALL обеспечивать способ захвата точного model input (system prompt + messages + retrieved docs) — через тестовый дубль BedrockService или логирование сконструированного промпта.
2. WHEN выполняется проверка приёмки шага 4 сценария, model input inspection SHALL подтверждать: содержимое третьего (невыбранного) документа отсутствует в system prompt, retrieved context и истории.
3. THE Captured model input SHALL быть достаточным для машинной проверки свойства P1 (поиск фрагментов содержимого внешних документов в model input).

### Requirement 8: Демонстрационный сценарий приёмки

**User Story:** As a демонстратор, I want сквозной демо-сценарий, so that проверить все гарантии Capsule за один прогон.

#### Acceptance Criteria

1. WHEN демо-набор подготовлен, THE Demo Fixture SHALL содержать одно обращение и три материала, при этом факт X подтверждается только третьим документом. Содержимое обращения, тексты материалов и формулировка факта X — на английском языке (примерное значение-образец факта X: `"The exact disputed transaction amount"`).
2. WHEN сотрудник выбирает два материала из трёх и запускает разбор, THE Capsule SHALL выдать сводку: факты со ссылками на два выбранных материала и факт X в unconfirmed[] с запросом третьего материала.
3. WHEN сотрудник добавляет третий документ (materialIds из трёх) и повторяет разбор, THE Capsule SHALL выдать факт X в facts[] со ссылкой на третий материал.
4. WHEN выполняется model input inspection обоих прогонов, THE проверка SHALL подтвердить: в первом прогоне содержимое третьего документа отсутствует в model input; во втором — присутствует, так как документ явно выбран.
5. WHEN приёмка выполняется через интерфейс Boundary Console из связанной frontend-спеки (capsule-case-review-ui), THE сценарии 8.2–8.3 SHALL выполняться теми же шагами (выбор 2 из 3 → unconfirmed + requested → добавление 3-го → факт X с ссылкой); UI-детали приёмки определены в capsule-case-review-ui Req 6.

### Requirement 9: Нефункциональные ограничения

**User Story:** As a инженер, I want реализацию в рамках ограничений фреймворка и 2-часового окна, so that демонстрация была воспроизводимой и деплойабельной.

#### Acceptance Criteria

1. THE Implementation SHALL использовать AWS SDK v3 (modular imports) и канон LambdaDefinition<TTies> с object-based ties (@worktif/runtime).
2. THE Lambda bundle SHALL не превышать 10MB.
3. THE Implementation SHALL завершаться в окне ~2 часов: один сотрудник, одно обращение, три материала, без auth-провайдеров и без multi-tenant; UI первого сценария реализуется связанной frontend-спецификацией capsule-case-review-ui (React + MUI по эталону public/website/index.html) — в рамках основной спеки UI не реализуется, UI-объём определён связанной спекой.
4. WHILE OpenSearch или DynamoDB недоступны, THE Capsule SHALL деградировать корректно (пустой retrieved context / пустая история) без падения запроса.
5. THE Implementation SHALL be written entirely in English: all code, identifiers, comments, JSDoc, API error messages, demo fixture content, and documentation produced during implementation. The specification document language (Russian) does not affect implementation language.

## Корректностные свойства (PBT-ready, сводка)

Свойства выше распределены по требованиям; сводка для фазы тестов:

- **P1 (boundary isolation)**: AC 2.4, 2.5 — для любых materialIds и любых внешних документов их содержимое не появляется в model input.
- **P2 (provenance)**: AC 4.3 — каждый факт в facts[] ссылается на materialId из selected.
- **P3 (unconfirmed marking)**: AC 5.1 — факт, подтверждаемый только внешним документом, помечается unconfirmed.
- **P4 (composition change)**: AC 6.3 — model input меняется только при явном изменении materialIds.

Примечание: UI-свойства (UI-P1..UI-P3) тестируются в связанной frontend-спеке capsule-case-review-ui; границы P1–P4 бэкенда не меняются.

Тестовый подход: PBT с моками сервисов (чистая логика сборки контекста и фильтрации), интеграционная проверка демо-сценария (шаги 1–5) с тестовым дублём BedrockService для model input inspection.
