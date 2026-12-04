# Requirements Document

## Introduction

Boundary Console — интерфейс первого рабочего сценария Capsule (спека `capsule-bounded-case-review`). Сотрудник выбирает материалы поручения из демо-набора, вводит обращение, запускает разбор, получает сводку `CaseSummary` (факты с источниками, неподтверждённые факты, запрошенные материалы) и явным действием добавляет недостающий материал для повторного разбора.

Визуальный эталон — `public/website/index.html`. Тема переносится в Material UI v7 (`createTheme` + Emotion) без нового дизайна: палитра, типографика, формы, состояния, эффекты (engineering grid, perspective-консоль, анимация строк feed, мигающий курсор, чипы, approve-панель, `prefers-reduced-motion`) воспроизводятся по исходнику; новые элементы сценария собираются из стандартных MUI-компонентов в той же теме.

Объём — минимальный рабочий консоль-экран поверх готового бэкенда основной спеки, окно реализации ~2 часа. Один экран, один сценарий, ничего лишнего (YAGNI).

## Glossary

- **Boundary Console**: React-страница (роут `/console`), реализующая экран рабочего сценария Capsule.
- **Material Selector**: Блок UI (чекбоксы/чипы) для явного выбора материалов демо-набора; source of truth состава materialIds в UI-состоянии.
- **Review Request**: POST /cases/review с телом {caseId, message, materialIds[]}.
- **CaseSummary**: Ответ бэкенда: facts: [{fact, sourceId}], unconfirmed: [{fact, reason}], requested: [{materialTitle, why}].
- **Summary Panel**: Блок UI, отображающий CaseSummary: факты с чипами sourceId, unconfirmed-факты с warn-стилем, requested-блоки с действием добавления.
- **Live Feed**: Панель выполнения (mono-шрифт), отображающая статус разбора: loading, выполнено, ошибка; визуально соответствует feed эталона.
- **Theme (CapsuleTheme)**: MUI-тема, созданная `createTheme` из CSS-переменных эталона.
- **Demo Material Set**: Три материала демо-набора бэкенда: mat-001, mat-002, mat-003 (факт X подтверждается только mat-003).
- **Add Material Action**: Явное действие сотрудника, расширяющее materialIds выбранным материалом и запускающее повторный разбор.

## Requirements

### Requirement 1: Экран Boundary Console с блоками сценария

**User Story:** As a сотрудник, I want один экран с выбором материалов, вводом обращения и сводкой разбора, so that я выполняю весь сценарий поручения без навигации.

#### Acceptance Criteria

1. THE Boundary Console SHALL отображать селектор материалов демо-набора (mat-001, mat-002, mat-003) с визуальным состоянием selected (чипы/чекбоксы).
2. THE Boundary Console SHALL отображать поле ввода обращения/поручения и кнопку запуска разбора.
3. WHEN разбор завершён успешно, THE Boundary Console SHALL отобразить Summary Panel: факты со ссылками-источниками (чипы sourceId), блок unconfirmed в warn-стиле, блок requested с явным действием "Add material".
4. THE Boundary Console SHALL отображать Live Feed со статусом выполнения разбора (loading/выполнено/ошибка) в mono-стиле эталона; статусы отображаются английскими строками-эталонами: "Loading…", "Review complete", "Request failed"; кнопка запуска — "Run review", действие добавления материала — "Add material".
5. THE Layout страницы SHALL соответствовать эталону: sticky top-bar (brand dot + nav + runtime status), main-грид 1.05fr/1fr, footer.

### Requirement 2: Действия сотрудника

**User Story:** As a сотрудник, I want выбирать материалы, запускать разбор, просматривать источники и добавлять материалы, so that я управляю границей данных поручения из UI.

#### Acceptance Criteria

1. WHEN сотрудник переключает материал в селекторе, THE Material Selector SHALL изменять состав materialIds UI-состояния; состав меняется только этим явным действием.
2. WHEN сотрудник нажимает кнопку запуска разбора, THE Boundary Console SHALL отправить POST /cases/review с телом {caseId, message, materialIds[]} из текущего UI-состояния.
3. WHEN сводка содержит факт со sourceId, THE Summary Panel SHALL отображать sourceId как чип, идентифицирующий материал-источник.
4. WHEN запрошенный материал (requested) доступен в демо-наборе, THE Boundary Console SHALL предлагать действие "Add material", которое добавляет его materialId в materialIds UI-состояния.
5. WHEN сотрудник подтверждает добавление материала, THE Boundary Console SHALL выполнить повторный разбор с расширенным materialIds (действие Add Material).
6. WHEN сотрудник запускает разбор без выбранного обращения или без единого материала, THE Boundary Console SHALL не отправлять запрос и отображать инлайн-подсказку о незаполненном поле.

### Requirement 3: Состояния экрана

**User Story:** As a сотрудник, I want видеть понятные состояния интерфейса, so that я всегда понимаю, что происходит с разбором.

#### Acceptance Criteria

1. WHEN ни один материал не выбран, THE Material Selector SHALL отображать состояние пустого выбора и кнопка запуска SHALL быть неактивной.
2. WHILE разбор выполняется, THE Boundary Console SHALL отображать loading-состояние (Live Feed, неактивная кнопка запуска).
3. WHEN разбор выполнен, THE Boundary Console SHALL отобразить сводку в состоянии успеха.
4. WHEN бэкенд вернул 400, THE Boundary Console SHALL отобразить сообщение error из ответа {error} в состоянии ошибки.
5. WHEN бэкенд вернул 500 или сеть недоступна, THE Boundary Console SHALL отобразить сообщение об ошибке разбора в состоянии ошибки с возможностью повторить; эталонные английские строки: "Request failed: service unavailable" и кнопка "Retry".
6. WHEN сводка содержит unconfirmed-факт, THE Boundary Console SHALL отображать его с reason и связанным requested-материалом (warn-стиль + блок requested).
7. WHEN материал добавлен и повторный разбор выполнен, THE Boundary Console SHALL отображать новый состав materialIds в селекторе и обновлённую сводку.

### Requirement 4: Тема MUI — перенос эталона

**User Story:** As a сотрудник, I want визуально консистентный интерфейс в стиле эталона, so that консоль выглядит как часть продукта Capsule.

#### Acceptance Criteria

1. THE CapsuleTheme SHALL быть создана через `createTheme` с палитрой эталона: bg #0a0c10, panel #10141b, line #1f2632, ink #e8ecf3, dim #7d8797, accent #ffba66, ok #4ade80, warn #fbbf24, denied #f87171; фон — radial-gradient #1a2130.
2. THE CapsuleTheme SHALL задавать типографику: system-ui 16px/1.55; mono ui-monospace/SF Mono/Menlo; h1 clamp(2.4rem, 5.4vw, 4.3rem) letter-spacing -.03em; feed .84rem/1.75 mono; chips .72rem.
3. THE CapsuleTheme SHALL задавать формы: radius 10/12/16/6, border 1px var(--line), top-bar backdrop-filter blur(8px) на #0a0c10dd.
4. THE Boundary Console SHALL воспроизводить эффекты эталона без готового MUI-механизма: engineering grid фон (56px, mask radial), perspective(1200px) rotateY(-4deg) rotateX(1.5deg) → hover none (transition .6s cubic-bezier(.22,.61,.36,1)), анимация строк feed (opacity 0/translateY(6px) → .45s forwards), мигающий курсор (blink 1s steps(2)), approve-панель (dashed #ffba6655, bg #1a1509), cta hover translateY(-2px) + shadow #ffba6633.
5. WHERE prefers-reduced-motion: reduce активна, THE Boundary Console SHALL отключать все анимации и переходы (grid-фон и layout сохраняются).
6. THE Новые элементы сценария SHALL использовать стандартные компоненты MUI (Button, Checkbox/Chip, TextField, LinearProgress/CircularProgress, Alert/Box) со стилями из CapsuleTheme.

### Requirement 5: Корректностные свойства UI

**User Story:** As a инженер, I want проверяемые инварианты UI-состояния, so that UI не искажает контракт бэкенда.

#### Acceptance Criteria

1. FOR ALL запросов разбора, THE materialIds в теле запроса SHALL точно соответствовать текущему UI-выбору селектора (свойство UI-P1, состав materialIds == состояние выбора).
2. FOR ALL отображённых фактов сводки, THE sourceId чип SHALL отображаться и принадлежать множеству materialIds, использованных в запросе (свойство UI-P2, provenance отображения).
3. WHEN отображается unconfirmed-факт, THE Summary Panel SHALL отображать соответствующий requested-материал с действием добавления (свойство UI-P3, unconfirmed ⇒ requested).
4. THE Round-trip: WHEN повторный разбор после добавления mat-003 выполнен, THE Summary Panel SHALL отображать факт X в facts со ссылкой mat-003.

### Requirement 6: Пользовательский сценарий приёмки через UI

**User Story:** As a демонстратор, I want пройти сценарий основной спеки целиком через UI, so that проверить работоспособность Capsule end-to-end без curl.

#### Acceptance Criteria

1. WHEN сотрудник выбирает 2 материала из 3 (без mat-003) и запускает разбор, THE Boundary Console SHALL отобразить сводку: факты со ссылками на два выбранных материала и факт X в unconfirmed с requested на третий материал.
2. WHEN сотрудник нажимает "Add material" (mat-003) и подтверждает повторный разбор, THE Boundary Console SHALL отобразить факт X в facts со ссылкой mat-003.
3. THE Тема и эффекты консоли SHALL проходить по-элементную сверку с эталоном (чек-лист: цвета палитры, типографика h1/feed/chips, радиусы, grid-фон, hover-поворот консоли, анимация строк, курсор, approve-панель, cta hover, reduced-motion).

### Requirement 7: Нефункциональные ограничения

**User Story:** As a инженер, I want реализацию в рамках ограничений SSR-фреймворка, so что консоль деплойется без переделок инфраструктуры.

#### Acceptance Criteria

1. THE Implementation SHALL использовать MUI v7 + @emotion/* (ThemeProvider, createTheme, настройки компонентов) поверх react 19 / react-router 7.
2. THE Browser bundle SHALL не превышать 500KB gzip.
3. WHILE выполняется первый рендер (SSR/гидратация), THE src-код SHALL не обращаться к window/document (браузерные API только в useEffect или гвардах); первый рендер сервера и клиента SHALL совпадать.
4. THE Implementation SHALL не включать AWS SDK и серверные сервисы (bedrock/memory/search) в браузерный бандл; UI обращается только к POST /cases/review.
5. THE Implementation SHALL завершаться в окне ~2 часов: один экран, один сценарий, без дополнительных библиотек сверх MUI + Emotion.
6. THE Frontend implementation SHALL be written entirely in English: all code, identifiers, comments, UI labels, button texts, status messages, error messages, feed lines, and test data. No Russian text SHALL appear in the user interface.
