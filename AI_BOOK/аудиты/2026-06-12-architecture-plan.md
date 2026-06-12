# Architecture Plan — целевая архитектура miniapp

Дата: 2026-06-12  
Область: frontend, backend, данные, owner dashboard  
Режим: readonly-аудит, без изменений файлов

## Главный вывод

Проект уже движется в правильную сторону: backend разбит на `routes -> services -> repositories`, есть `AccessScope`, permission guards, API-фасады на frontend и архитектурные тесты против возврата legacy.

Но miniapp всё ещё в переходном состоянии:

- frontend держится на глобальном `S`
- много `window.*`
- ручной порядок script tags
- часть income flow всё ещё проходит через `income_legacy_bridge` к `api_miniapp_legacy.py`
- owner dashboard пока статичный макет

Целевое состояние: miniapp как продукт должен иметь один app shell, один data lifecycle, доменные API contracts и owner dashboard как главную консоль владельца, а не статический макет.

## Принципы целевой архитектуры

1. Единый lifecycle страниц: `auth -> bootstrap scope -> load page bundle/domain data -> render -> background refresh -> invalidate affected domains`.
2. Backend является источником истины для метрик, прав, статусов, периодов и денежных расчётов.
3. Frontend отображает view-model, а не пересчитывает продуктовые факты из сырых массивов.
4. API contracts имеют стабильный envelope: `{ ok, data/error, meta }`.
5. Ошибки, даты, деньги, id, pagination и permissions описаны одинаково во всех endpoints.
6. Legacy слой считается quarantine-зоной: новые routes не импортируют legacy, bridge имеет список оставшихся функций и дату удаления.
7. Owner dashboard становится точкой сборки: финансы, payroll, команды, цели, риски, best checks, activity, уведомления, liquidity/requisites, прогнозы.
8. Данные делятся на read models и write commands: dashboards читают агрегаты, формы отправляют команды.

## Рекомендуемая очередность

### 1. Зафиксировать контрактную карту API

Описать все `/api/miniapp/*`:

- owner/teamlead/operator доступ
- request/response
- ошибки
- refresh policy
- cache policy
- required permissions

Начать с:

- auth
- team-dashboard
- income
- payroll
- notifications
- stage4 analytics
- owner dashboard

### 2. Завершить backend-декомпозицию legacy

Вынести из `api_miniapp_legacy.py` оставшиеся:

- income create
- income cancel
- screen upload/view
- OCR hooks
- notification side effects

Целевые модули:

- `income_service`
- `income_repo`
- `income_screen_service`
- notification service

После этого:

- удалить `income_legacy_bridge.py`
- расширить `tests/test_architecture_invariants.py`
- запретить runtime-импорты legacy из новых routes/services

### 3. Ввести единый frontend data layer

Вместо `loadStateFromBackend()` как списка независимых глобальных загрузок сделать registry доменов:

- `session`
- `people`
- `income`
- `teams`
- `goals`
- `shifts`
- `payroll`
- `notifications`
- `analytics`

У каждого домена:

- `load`
- `refresh`
- `invalidate`
- `status`
- `error`
- `lastLoadedAt`
- `inFlight`

### 4. Разобрать legacy frontend state

`S` оставить временным adapter-слоем, но новые views должны читать из domain stores и view-models.

Постепенно вынести:

- `INCOME_HISTORY`
- `OPS`
- `MODELS`
- `EXPENSES`
- payroll globals
- shift globals
- notification globals

### 5. Перевести owner dashboard из static mock в продуктовый dashboard

Сделать endpoint:

`GET /api/miniapp/owner/dashboard?period=...`

Он должен отдавать готовые блоки:

- health
- revenue
- profit
- payroll liabilities
- expenses
- team pace
- operator risks
- alerts
- forecast
- top/bottom performers
- activity

UI должен только рендерить секции, а не собирать продуктовые метрики на клиенте.

### 6. Разделить admin analytics и owner dashboard

Admin analytics остаётся операционным drilldown.

Owner dashboard становится executive layer:

- меньше таблиц
- больше решений
- тренды
- риски
- действия
- прогнозы

### 7. Навести порядок в загрузке ассетов

Сейчас `templates/miniapp.html` зависит от ручного порядка десятков script tags.

Ближайший этап:

- формализовать порядок scripts
- добавить smoke-test на наличие глобалов
- выделить dependency map

Целевое состояние:

- перейти к сборке модулей или строгому module loader
- убрать зависимость от случайного порядка глобалов

## Критерии готовности

- `api_miniapp_legacy.py` не используется runtime-кодом.
- Все новые endpoints имеют service/repository слой и contract tests.
- `loadStateFromBackend()` больше не знает обо всех доменах напрямую.
- Owner dashboard работает на реальных агрегатах, без hardcoded demo значений.
- Права `owner/teamlead/operator` проверяются одинаково на backend и только дублируются на frontend для UX.
- Денежные суммы, даты payroll, goal periods и статусы считаются на backend.
- Есть smoke-сценарии:
  - auth
  - owner dashboard
  - teamlead stats
  - operator income
  - payroll
  - notifications

## Риски миграции

- Самый большой риск: тихое расхождение метрик, если часть расчётов останется на клиенте, а часть переедет на backend.
- Второй риск: права доступа. Owner/teamlead/operator scope уже сложный, поэтому каждый новый dashboard endpoint должен тестироваться на видимость команд и операторов.
- Payroll и late income чувствительны к timezone и периодам, их нельзя переносить “по месту” без regression tests.
- Удаление legacy income flow затронет screens/OCR/notifications/payroll reconciliation. Это нужно мигрировать вертикальным срезом, а не отдельными файлами.
- Ручной script order может ломать частичные refactor’ы, пока нет module build или строгого dependency map.

## Практическая дорожная карта

### P0 — стабилизация

1. Serialized polling.
2. Route tokens / AbortController.
3. Critical/non-critical bootstrap.
4. DB env/config fix.
5. Requirements для DB.
6. Запрет runtime DDL.

### P1 — единый data layer

1. Domain registry на frontend.
2. Query cache с TTL и in-flight dedupe.
3. Backend bootstrap endpoint.
4. Timestamp ranges вместо `::date`.
5. Partial indexes для income/payroll.

### P2 — legacy quarantine

1. `S` как adapter, не source of truth.
2. Income legacy flow в services/repositories.
3. Per-team goals как единственный source of truth.
4. Architecture invariant tests.

### P3 — owner dashboard

1. Owner dashboard aggregate endpoint.
2. OwnerDashboardViewModel.
3. Подключение реальных секций вместо hardcoded mock.
4. Alerts/forecast/risk/actions.
5. Разделение owner dashboard и admin analytics.
