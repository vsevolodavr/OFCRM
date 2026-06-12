# Frontend Loading Audit — miniapp

Дата: 2026-06-12  
Область: `/app/web/static/miniapp`  
Режим: readonly-аудит, без изменений файлов

## Главный вывод

Фронтенд miniapp построен вокруг legacy-глобала `S`, новых фасадов без полноценной реактивности и набора несогласованных фоновых загрузок. Основные риски: перекрывающийся polling, дублирующие запросы и рендеры, серверный snapshot-cache поверх `no-store`, а также owner dashboard как статичный макет без контракта данных.

## Ключевые баги и риски

- `components/NotificationsRuntime.js` / `startLivePolling`: `setInterval(tick, 5000)` запускает async `tick` без in-flight guard. Если сеть или сервер отвечает дольше 5 секунд, тики накладываются и старый ответ может перезаписать более свежие данные.
- `actions/dataActions.js` / `loadStateFromBackend`: bootstrap ждёт большой набор независимых API до первого рендера. Ошибки часто проглатываются через `.catch(()=>null)`, поэтому loader может исчезнуть, а страница стартует с частично пустым состоянием.
- `actions/dataActions.js` / `loadShifts` и `loadShiftSession`: в bootstrap идут параллельно; для admin `loadShiftSession()` снова вызывает `loadShifts()`. Для operator оба потока пишут `S.shiftStart`, что даёт race по статусу смены.
- `components/BottomNav.js` / `goPage`: навигация одновременно меняет DOM-классы, пишет `S.page`, запускает загрузки и рендерит `innerHTML`. Нет route-token или abort-механизма.
- `state/store.js`, `state/uiStore.js`, `state/domainStore.js`, `state/legacyState.js`: `MiniAppStore` сейчас фасад совместимости, не источник истины. Реальные данные живут в `S`, `OPS`, `MODELS`, `INCOME_HISTORY`, `SHIFT_*`.
- `snapshot_cache.py`: серверный snapshot-cache игнорирует `_ts` в query. Клиентские `cache:"no-store"` и `?_ts=Date.now()` не гарантируют свежесть для realtime endpoints.
- `views/owner/OwnerDashboardView.js` / `renderOwnerDashboard`: owner dashboard полностью статичен, с hardcoded цифрами, именами, кошельками, forecast и alert-ами.

## Почему загрузка медленная и нестабильная

- Первый экран блокируется цепочкой `initAuth -> loadStateFromBackend -> buildNav -> goPage("stats")`.
- После первого экрана стартуют secondary loads, payroll через `setTimeout`, затем polling сразу делает свой `tick`. Получается волна запросов после загрузки.
- Многие страницы делают full rerender через `el.innerHTML = ...`; это сбрасывает scroll, DOM-состояние, focus, раскрытые панели и Chart instances.
- `refreshIncomeDependentViews()` на изменение income может дернуть payroll, stats, analytics, salary, profile, project и income.
- Данные кэшируются на разных уровнях: часть в `S`, часть всегда `no-store`, часть сервером snapshot-ится. UI может показывать смесь старых и новых данных.

## Целевая единая схема загрузки страниц

Ввести единый `PageController`:

1. `enter(route)`
2. `load(route, { force, signal })`
3. `render(route, data)`
4. `refresh(route)`
5. `leave(route)`

Для каждого route нужен `routeVersion` или `AbortController`: любой async ответ применяет данные только если route всё ещё актуален.

Store должен стать единственным источником данных:

- `session`
- `ui`
- `entities`
- `queries`

Legacy `S` на переходном этапе должен быть adapter-слоем, а не местом новых данных.

## Query layer

Нужен query-слой с TTL и in-flight dedupe:

- `teamDashboard`
- `incomeHistory`
- `shifts`
- `notifications`
- `payroll`
- `requisites`

Повторные запросы должны переиспользовать уже запущенный promise, а не стартовать заново.

## Что делать с legacy-слоем

- Не расширять `S` новыми owner-dashboard полями.
- `MiniAppUiStore` должен перестать быть snapshot-only: нужен `setUi(patch)` / `subscribe` или централизованные mutators.
- `persistStateNow()` сейчас no-op, а `schedulePersist()` создаёт иллюзию сохранения. Либо восстановить persisted UI contract, либо удалить этот слой из UX-логики.
- `api_miniapp_legacy.py` не подключается как основной blueprint, но хранит старую логику. Его лучше вынести в deprecated-документацию или удалить после проверки.
- Inline `onclick` и строковый HTML оставить только на время миграции; новые страницы писать как render-модули с event delegation внутри root.

## Owner dashboard

Сейчас это макет: `views/owner/OwnerDashboardView.js` содержит `OWNER_DASHBOARD_HTML` с фиксированными значениями, а `styles/owner-dashboard.css` живёт отдельной визуальной системой.

Что нужно подключить:

- Agency Health: revenue, liquidity, pace, риски.
- Radar: today/yesterday/pace/forecast по agency и drilldown по operators/teams.
- Financial Snapshot и Profit Waterfall: revenue, payroll, expenses, net profit, margin.
- Money Map: реальные wallets/requisites/balances или отдельный accounting contract.
- Owner Alerts: нормализованные alerts из risk/forecast/liquidity/payroll anomalies.
- Top / Bottom: модели и чатеры за период, с margin/growth/goal pace.

Нужный backend contract:

`GET /api/miniapp/owner-dashboard?period=month&date_from=&date_to=`

Payload:

- `period`
- `agency`
- `health`
- `radar`
- `financial_snapshot`
- `waterfall`
- `money_map`
- `alerts`
- `top_bottom`
- `forecast`
- `updated_at`

## Приоритетный план

1. Стабилизировать загрузку: serialized polling, route tokens/abort, убрать дубли `loadShifts`, добавить in-flight dedupe.
2. Разделить bootstrap на critical и non-critical: auth + минимальный route data до первого render, остальное фоном.
3. Ввести query cache/store как источник истины и первыми перевести `teamDashboard`, `incomeHistory`, `shifts`, `notifications`.
4. Ограничить blast radius ререндера: soft refresh блоков вместо полного `innerHTML`.
5. Согласовать snapshot-cache с frontend fresh policy: `refresh=1`, отказ от snapshot для realtime endpoints или версионированные `updated_at`.
6. Интегрировать owner dashboard через `OwnerDashboardViewModel` и backend aggregate endpoint.
