# Backend + Database Audit — miniapp

Дата: 2026-06-12  
Область: backend, API, PostgreSQL  
Режим: readonly-аудит, SQL только `SELECT` / `EXPLAIN`

## Главный вывод

Backend уже в целом разделён на `routes -> services -> repositories`, но есть конфигурационные риски, legacy-раздвоение и разрозненные hydrate endpoints. Часть запросов плохо масштабируется из-за `date-cast`, JSON-фильтров и N+1-паттернов.

Фактическая БД: PostgreSQL `localhost/ofbot_db`.

## Архитектура backend сейчас

Backend на Flask:

- `main_web.py` поднимает `app.web.web`
- основной API blueprint `/api/miniapp` собирается в `app/web/api_miniapp.py`

Слои:

- routes: `app/web/routes/*`
- auth/scope: `app/web/miniapp_auth.py`, `app/web/common/decorators.py`, `app/services/access.py`
- business logic: `app/services/*`
- SQL/repositories: `app/repositories/*`
- DB pool: `app/db/pg.py`
- миграции: `app/db/miniapp_migrations.py`

Домены:

- users/operators/models
- income/expenses
- admin notifications
- teams
- team goals
- agency goal
- payroll
- shifts
- leaderboard
- risk
- activity
- stage4 analytics

## Баги, риски и узкие места

- Критично: `app/db/pg.py` читает `DATABASE_URL` на import-time, а `main_web.py` импортирует `run_migrations` до `load_dotenv()` из `app/web/web.py`. Если systemd/process env не экспортирует `DATABASE_URL`, `.env` не спасёт DB layer.
- `requirements.txt` не содержит `psycopg2`, хотя код импортирует `psycopg2`. В системном Python импорт реально падает.
- `app/config.py` декларирует “все env только здесь”, но `os.getenv()` используется во многих модулях: `pg.py`, `web.py`, `miniapp_auth.py`, `snapshot_cache.py`, `payroll_service.py`, legacy и др.
- Есть раздвоение goal-модели: новая per-team схема `miniapp_team_goals/*` и старая singleton-схема `miniapp_team_goal_settings` / `goal_id=1`.
- `app/web/api_miniapp_legacy.py` огромный и содержит старые DDL/route/logic куски. Он не основной blueprint, но bridge-слои всё ещё используют legacy income.
- Snapshot-cache ускоряет повторы, но не решает проблему: miniapp всё ещё собирает состояние из множества endpoints.
- Owner задан hardcoded Telegram allow-list в `app/services/access.py`, а не в БД/настройках.

## БД, индексы и запросы

Текущий размер небольшой:

- `income_entries` примерно 831 строка
- `admin_notifications` примерно 766 строк

Пока планы терпимые, но паттерны не масштабируются.

Проблемы:

- Много запросов используют `occurred_at::date BETWEEN ...`: income list, team metrics, leaderboard, risk, stage4 analytics. Это мешает нормальному range-scan по `occurred_at`; в `EXPLAIN` для admin income и team metrics виден `Seq Scan on income_entries`.
- Payroll фильтрует статус через `COALESCE(payload_json->>'status','pending')='pending'`; частичных или выраженческих индексов под pending payouts нет.
- В `stage4_analytics_service.analytics_payload()` есть N+1: для каждого оператора вызывается `previous_operator_amount()`.
- `payroll_service.operator_period_calc()` на одного оператора делает несколько отдельных агрегатов по `income_entries`, плюс настройки и revenue-by-model. Bulk payroll умножает это на всех операторов/моделей.
- `teams_overview_payload()` уже батчит команды/цели/targets, но metrics всё равно идут через тяжёлые агрегаты по `income_entries`.
- Есть runtime DDL/ensure в обычном коде: `teams_repo.ensure_team_roster_events_table`, `ensure_team_journal_table`, `goal_service.ensure_agency_goal_row`.

Что добавить по индексам и запросам:

- Переписать date-фильтры на `occurred_at >= start_ts AND occurred_at < end_ts`, без `::date`.
- Добавить partial indexes для approved income: `(status, occurred_at) WHERE status='approved'`.
- Уточнить индексы `(operator_id, status, occurred_at)` и `(model_id, status, occurred_at)` после приведения запросов к timestamp ranges.
- Добавить partial/expression indexes для pending payroll JSON status или вынести status/period_kind в обычные колонки.

## API contracts для быстрой загрузки miniapp

Сейчас bootstrap разбит на много endpoints:

- `/auth`
- `/me`
- `/operators`
- `/models`
- `/team-dashboard`
- `/agency-goal`
- `/team-goal`
- `/team-goal/progress`
- `/kpi-goals`
- `/payment-requisites/tree`
- `/income`
- `/expenses`
- `/admin/notifications`
- `/leaderboard`
- `/activity/feed`
- `/risk/summary`
- `/insights/best-checks`
- `/payroll/*`

Нужен единый read endpoint:

`GET /api/miniapp/bootstrap?scope=owner|teamlead|operator&version=...`

Payload:

- `auth`: user, role, scope, permissions
- `reference`: teams, operators, models, requisites, kpi_subtypes
- `goals`: agency_goal, team_goals, kpi_goals
- `dashboard`: team_dashboard или owner_dashboard summary
- `finance`: current income window summary, expenses summary, payroll pending summary
- `notifications`: counters + first page
- `analytics`: leaderboard/activity/risk короткие срезы
- `meta`: server_time, cache_version, data_versions/updated_at

Детальные страницы должны грузиться отдельными lightweight endpoints.

## Owner dashboard backend

Нужно дописать:

- owner dashboard service/repository, а не сборку на фронте из 10 endpoints
- unified summary: gross income, standard/alt/KPI, expenses, net, payroll pending/paid, agency goal progress, team goal progress
- разрезы по командам, операторам, моделям, периодам, top/bottom performers, risk flags
- материализованный или кэшируемый read-model; `operator_daily_stats` уже есть в схеме, но выглядит недоиспользованным
- единый period resolver и timezone policy для dashboard/payroll/income
- убрать legacy singleton team goal из owner-facing расчётов или явно пометить как deprecated

## План backend + DB по приоритетам

### P0

- Исправить загрузку env: `load_dotenv()` до импорта DB layer или перенести DB config в `app/config.py`.
- Добавить DB dependencies в `requirements.txt`: минимум `psycopg2-binary` или выбранный production пакет.
- Запретить runtime DDL вне миграций.
- Зафиксировать per-team goals как source of truth, legacy `goal_id=1` вынести в deprecation plan.

### P1

- Переписать date filters на timestamp ranges без `::date`.
- Добавить или уточнить partial indexes для approved income и pending payroll.
- Убрать N+1 в stage4 analytics и bulk payroll через batch aggregates.
- Сделать `GET /api/miniapp/bootstrap` и owner dashboard aggregate endpoint.

### P2

- Вынести owner allow-list в БД/settings.
- Унифицировать permissions: owner/admin/teamlead/operator.
- Ввести read-model для dashboard daily stats и регулярно пересчитывать или инкрементально обновлять.
- Сократить legacy bridge: перенести income create/cancel/upload из `api_miniapp_legacy.py` в нормальные services/repositories.
