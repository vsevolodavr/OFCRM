# MASTER SYSTEM MAP — OF Bot Mini App

> Синтез reverse-engineering отчётов (июнь 2026).  
> Детали по доменам — в соседних файлах `TASK_*.md`.  
> Правило: утверждения опираются на код; неподтверждённое помечено STATUS.

**Исходные отчёты:**

| Файл | Поток |
|------|-------|
| [TASK_A_L_architecture_dependencies.md](./TASK_A_L_architecture_dependencies.md) | Architecture + deps |
| [TASK_B_database.md](./TASK_B_database.md) | Database |
| [TASK_C_api.md](./TASK_C_api.md) | API |
| [TASK_D_I_frontend_state.md](./TASK_D_I_frontend_state.md) | Frontend + state |
| [TASK_E_F_revenue_income.md](./TASK_E_F_revenue_income.md) | Revenue + income |
| [TASK_G_H_payroll_analytics.md](./TASK_G_H_payroll_analytics.md) | Payroll + analytics |
| [TASK_J_K_cache_background.md](./TASK_J_K_cache_background.md) | Cache + background |

---

## 1. System Overview

### Назначение системы

Telegram Mini App + бот для агентства операторов OnlyFans/Fansly: внесение доходов, смены, команды, цели, payroll, аналитика, уведомления админов.

**Entry points (код):**
- Web: `/opt/of_bot_main/main_web.py` → `app.web.web.app` (Flask, `threaded=True`)
- Bot: `/opt/of_bot_main/main_bot.py` → `app.bot.app.main()` → `run_polling`
- Deploy: `systemd/of_web.service`, `systemd/of_bot.service` (пути в unit: `/opt/of_bot`, не `/opt/of_bot_main`)

### Основные сущности

`app_users`, `operators`, `models`, `income_entries`, `miniapp_teams`, `miniapp_team_goals`, `miniapp_operator_payouts`, `miniapp_payment_requisites`, `shift_sessions`, `admin_notifications`, `miniapp_expenses`

### Пользовательские роли

| Роль | Определение (код) | Файл |
|------|-------------------|------|
| **owner** | `telegram_id in OWNER_TELEGRAM_IDS` | `app/services/access.py` |
| **teamlead (admin)** | `app_users.role = admin` | `miniapp_auth.resolve_miniapp_access` |
| **operator** | `operators` + `app_users` | same |

`AccessScope`: `visible_team_ids`, `editable_team_ids`, `can_view_all_teams`, `can_edit_all_teams` — `resolve_scope()` в `access.py`.

### Ключевые процессы

1. Внесение дохода (standard/alt/kpi, split, late income)
2. Approve/reject уведомлений → смена `income_entries.status`
3. Payroll materialization после approve
4. Team goals / agency goals
5. Screen VM first paint (operator) vs legacy `INCOME_HISTORY` (admin analytics)

### Стек

Flask + python-telegram-bot + PostgreSQL (`app/db/pg.py`, ThreadedConnectionPool) + static miniapp JS (globals + MiniAppStore/QueryClient).

---

## 2. Folder Map

```
/opt/of_bot_main/
├── main_web.py, main_bot.py          # entry points
├── app/
│   ├── config.py                     # central env (частично дублируется в модулях)
│   ├── bot/                          # Telegram handlers
│   ├── web/
│   │   ├── web.py                    # Flask app, auth routes, snapshot hooks
│   │   ├── api_miniapp.py            # Blueprint /api/miniapp (20 route modules)
│   │   ├── api_miniapp_legacy.py     # NOT mounted; income via bridge
│   │   ├── routes/                   # 23 route modules
│   │   ├── snapshot_cache.py
│   │   └── static/miniapp/           # frontend (64+ JS files)
│   ├── services/                     # 32 business logic modules
│   ├── repositories/                 # 17 DB repos
│   └── db/                           # pg.py, miniapp_migrations.py
├── templates/miniapp.html            # script load order, page divs
├── tests/                            # incl. test_architecture_invariants.py
├── AI_BOOK/                          # docs + manual scripts (не auto-run)
├── systemd/                          # of_web, of_bot units
└── scripts/                          # OCR, asset guard
```

**STATUS: NOT FOUND** — Dockerfile, CI, root README.md.

---

## 3. Database Map

**DDL:** `/opt/of_bot_main/app/db/miniapp_migrations.py` (`run_migrations()` на startup `main_web.py`).

**Core tables без CREATE в репо:** `app_users`, `operators`, `models`, `income_entries`, `income_entry_events`, `admin_notifications`.

**Miniapp tables (40+):** см. полный список в [TASK_B_database.md](./TASK_B_database.md).

### ER (FK/JOIN из кода)

```
app_users ← operators.user_id
operators ← income_entries.operator_id
models ← income_entries.model_id
miniapp_teams ← miniapp_team_members → operators
miniapp_team_goals ← miniapp_team_goal_targets → operators
operators ← miniapp_operator_payouts
models ← miniapp_model_payouts
shift_submissions ← shift_assignments ← shift_sessions
miniapp_requisite_groups ← miniapp_payment_requisites
income_entries ← activity_events, admin_notifications
```

**Две системы целей (код):**
- Per-team: `miniapp_team_goals`, `miniapp_team_goal_targets`
- Legacy singleton: `miniapp_team_goal_settings` (id=1), `miniapp_team_goal_operator_targets`

---

## 4. Domain Entities

| Сущность | Таблица | Create | Update | Delete |
|----------|---------|--------|--------|--------|
| IncomeEntry | `income_entries` | `income_repo.insert_income_entry` via `create_income` | `set_income_status`, approve flows | `income_delete_service`, admin delete |
| Operator | `operators` | `operator_service.create_operator_payload` | `operators_repo.update_operator_dynamic` | `deactivate_operator_by_id` |
| Team | `miniapp_teams` | `teams_repo` / `team_service.save_team_payload` | same | disband → journal |
| PaymentRequisite | `miniapp_payment_requisites` | `requisites_repo` | update/deactivate | soft delete |
| OperatorPayout | `miniapp_operator_payouts` | `payroll_service.materialize_*` | mark paid, bonus | cancel early batch |
| ShiftSession | `shift_sessions` | `shift_repo` open | close | — |
| AdminNotification | `admin_notifications` | income/shift/roster side effects | approve/reject/dismiss | cascade |

Полная таблица жизненного цикла — [TASK_B_database.md](./TASK_B_database.md) § Domain entities.

---

## 5. Data Flow Map

### Operator income submit

```
OperatorIncomeView.iSave
  → IncomeApi.create POST /api/miniapp/income
  → income_routes → income_legacy_bridge → api_miniapp_legacy.create_income
  → income_repo.insert_income_entry (PostgreSQL)
  → [if approved] reconcile_operator_payroll_after_income
  → refreshOperatorIncomeScreen → GET /api/miniapp/screens/income
  → income_screen_payload → applyScreenPayload (Zone B VM)
  → renderIncome()
```

### Admin approve payment

```
ProfileView / notification action
  → POST /api/miniapp/admin/notifications/:id/approve
  → notification_service.approve_notification_payload
  → notifications_repo.approve_income_entry (status='approved')
  → reconcile_operator_payroll_after_income
  → snapshot_cache.invalidate_snapshots_async
  → client: loadNotificationsDomain + [admin] loadIncomeHistoryDomain
```

### Admin analytics finance tab

```
AdminAnalyticsView → loadScreenData("analytics")
  → GET /screens/analytics?period=
  → _analytics_period_payload (server aggregates)
  → renderAnalyticsFinance (vm.totals, vm.finance)

Operators/Models tabs:
  → loadIncomeHistoryDomain → INCOME_HISTORY (Zone A)
  → client filter getApprovedEntries()
```

---

## 6. Business Logic Map

### Внесение дохода (operator)

| Этап | Файл | Условие / эффект |
|------|------|------------------|
| Entry | `OperatorIncomeView.js` `iSave` | Validates form, builds payload |
| Shift guard | `api_miniapp_legacy.create_income` | No open shift → only `late_income` (non-admin) |
| Requisite | same | `get_active_payment_requisite` → 409 if inactive |
| Status | same | alt/kpi/submit_for_review → `pending_admin`; standard OCR match → `approved` |
| Split | `income_split_service` | Two rows, `amount = round(total/2, 2)` |
| Post-save | `dataActions.refreshOperatorIncomeScreen` | VM reload, no `INCOME_HISTORY` for operator |

### Реквизиты

- List: `GET /payment-requisites` → `PAYMENT_REQUISITES` global
- Pick: `ensureSelectedRequisite()` — local active list
- Save guard: server `requisite_not_active` (409)

### KPI

- `entry_type='kpi'`, amount may be 0
- Count in SQL: `COUNT(*) WHERE entry_type='kpi'`
- Not included in team `total_amount` (standard+alt only)

---

## 7. Revenue Calculation Map

| Metric | File | Function | Formula (код) |
|--------|------|----------|---------------|
| Approved revenue | `income_repo.py` | `income_totals` | `SUM(amount) FILTER (status='approved')` |
| Team total | `team_service.py` | `_team_payload` | `standard_amount + alt_amount` |
| Team % | same | | `round(total / goal_amount * 100)` |
| Operator progress % | `miniapp_view_models.py` | `_operator_progress_payload` | `min(round(fact/target*100), 100)` |
| Spark (admin client) | `dataActions.js` | `recalcOperator` | daily sum from `INCOME_HISTORY` approved |
| Payroll revenue | `payroll_service.py` | `operator_period_calc` | SUM standard+alt approved in payroll period |
| Payout base | same | | `Σ(model_revenue × payout_percent)` |
| Net profit | `miniapp_view_models.py` | `_analytics_period_payload` | `approved_amount - payroll_total - expense_total` |
| Margin % | same | | `round(net_profit / approved_amount * 100)` |

Полные цитаты кода — [TASK_E_F_revenue_income.md](./TASK_E_F_revenue_income.md).

---

## 8. Analytics System Map

| Подсистема | Endpoint / источник | Период TZ | UI |
|------------|---------------------|-----------|-----|
| Admin screen analytics | `GET /screens/analytics` | UTC (`_period_bounds`) | `AdminAnalyticsView` finance tab |
| Admin operators/models tabs | `INCOME_HISTORY` client | filter by UI period | same view |
| Team dashboard | `GET /team-dashboard` | `date.today()` server local | `StatsView` owner/teamlead |
| Operator stats VM | `GET /screens/stats` | goal period | `StatsView` operator goals |
| Insights leaderboard | `GET /leaderboard` | UTC day/week/month | insight banners |
| Stage4 | `GET /stage4/analytics` | server local | **STATUS: NOT FOUND** — no view reference |
| Legacy summary | `GET /analytics/summary` | month | — |

Детали формул — [TASK_G_H_payroll_analytics.md](./TASK_G_H_payroll_analytics.md).

---

## 9. State Management Map

### Слои (frontend)

1. **`S`** — `state/legacyState.js` — UI wizard, tabs, notifications arrays
2. **`MiniAppStore`** — `state/store.js` — `screenData`, `domains`, `queries`
3. **`MiniAppQueryClient`** — TTL cache, in-flight dedupe — `state/queryClient.js`
4. **Legacy globals** — `appData.js` — `INCOME_HISTORY`, `OPS`, `MODELS`, `PAYMENT_REQUISITES`, …
5. **`persistStateNow`** — **no-op** (`dataActions.js` line 2881)

### Data zones (`dataActions.js`)

- **Zone A:** `INCOME_HISTORY` — admin analytics, journals, realtime
- **Zone B:** `screen:income`, `screen:stats` — operator hot path
- **Zone C:** `S.adminPaymentApprovals`, profile VM notifications

### Screen VM routes

`stats`, `salary`, `analytics`, `income`, `profile`, `project` — `loadScreenData()` → `ScreenApi.load`.

`dashboard` — **не VM**; static mock `OwnerDashboardView.js`.

Детали — [TASK_D_I_frontend_state.md](./TASK_D_I_frontend_state.md).

---

## 10. API Map

**Mounted:** 119 endpoints under `/api/miniapp/*` via `api_miniapp.py`.

**Группы:** auth, bootstrap, screens (6), income, payroll (16+), teams, goals, shifts, notifications, requisites, operators, models, expenses, insights, admin users.

**Legacy:** `api_miniapp_legacy.py` — 52 inline routes, **not registered**; income create/upload/cancel via `income_legacy_bridge.py`.

**Auth:** `@require_auth`, `@require_admin`, `@require_admin_permission(name)` — `miniapp_auth.py`, `decorators.py`.

Полный перечень — [TASK_C_api.md](./TASK_C_api.md).

---

## 11. Screen Map

| Page | View | Data source | Role |
|------|------|-------------|------|
| dashboard | `OwnerDashboardView.js` | static HTML mock | owner |
| stats | `StatsView.js` | VM `stats` + `team-dashboard` legacy | all |
| income | `OperatorIncomeView.js` | VM `income` (op); VM + `INCOME_HISTORY` (admin) | all |
| salary | `AdminPayrollView.js` | VM `salary` | admin payroll perm |
| analytics | `AdminAnalyticsView.js` | VM + `INCOME_HISTORY` | admin analytics perm |
| project | `AdminProjectView.js` | VM `project` + shift globals | admin |
| profile | `ProfileView.js` / `OperatorProfileView.js` | VM `profile` | all |
| wiki | `WikiView.js` | static | via profile |

Детали polling/loadRoute — [TASK_D_I_frontend_state.md](./TASK_D_I_frontend_state.md).

---

## 12. Event Map

| Event | Trigger | Chain |
|-------|---------|-------|
| income create | POST /income | legacy create → DB → [payroll reconcile] → snapshot invalidate |
| income approve | POST notifications/approve | status approved → payroll reconcile → activity event |
| income delete | admin delete | income_delete_service → refreshAfterIncomeDelete (parallel loaders) |
| screen refresh | route go / polling | loadScreenData → applyScreenPayload |
| payroll pay | POST payroll/.../pay | payout status paid |
| team save | POST /teams | teams_repo → overview invalidate |
| shift open/close | POST shifts/session/* | shift_repo → income guards |

Polling tick (5s): notifications always; income history 15s; requisites 60s; shifts 20s — `NotificationsRuntime.js`.

---

## 13. Dependency Graph

```
main_web.py
 └── app.web.web
      ├── snapshot_cache (before/after request)
      └── api_miniapp (Blueprint)
           └── routes/*.py
                └── services/*.py
                     └── repositories/*.py
                          └── app.db.pg → PostgreSQL

income_routes.py
 └── income_legacy_bridge.py
      └── api_miniapp_legacy.py (quarantine)

miniapp_view_models.py
 └── screen_view_cache + repos + summary services

static/miniapp
 └── bootstrap/init.js → dataActions.js → views/*.js
      └── api/*.js → /api/miniapp/*
```

**Layer violations (код):** `payroll_routes` → `operators_repo` direct; some routes → `pg_one`.

**Legacy import allowlist:** `test_architecture_invariants.py` — only `income_legacy_bridge`, `runtime_support_service`, `api_miniapp_legacy`.

---

## 14. Critical Paths

### 1. Поступление дохода (operator, approved path)

`OperatorIncomeView.iSave` → `create_income` → `insert_income_entry` → `reconcile_operator_payroll_after_income` → `invalidate_snapshots_async` → `refreshOperatorIncomeScreen`

### 2. Пересчёт аналитики (admin)

`loadIncomeHistoryDomain` / polling → `INCOME_HISTORY` → `recalcAllData` / `AdminAnalyticsView` OR `loadScreenData("analytics")` → `_analytics_period_payload`

### 3. Пересчёт зарплат

`approve_income_entry` → `reconcile_operator_payroll_after_income` → `materialize_operator_payroll_periods` → payroll cache invalidate → `GET /screens/salary`

### 4. Operator first paint

`initAuth` → `go("stats")` → `loadCriticalBootstrap` → `loadScreenData("stats"|"income"|…)` → `applyScreenPayload` → `renderStats`/`renderIncome`

---

## 15. Cache Map

| Layer | Location | TTL | Invalidate |
|-------|----------|-----|------------|
| HTTP snapshot | `/tmp/ofbot_miniapp_snapshots` | fresh 30s / stale 300s | POST/PUT/PATCH/DELETE miniapp writes |
| Screen VM memory | `screen_view_cache.py` | 15–30s | `invalidate_for_write_path` |
| Payroll file+memory | `/tmp/ofbot_payroll_cache` | 900s | payroll writes, `clear_payroll_file_cache` |
| QueryClient | browser memory | 10–60s per domain | `invalidate(prefix)`, polling |
| Insight | `S.insightCache` | 30s | `invalidateInsightCache` |
| localStorage | — | **disabled** | `persistStateNow` no-op |

Детали — [TASK_J_K_cache_background.md](./TASK_J_K_cache_background.md).

---

## 16. Duplicated Logic

| Алгоритм | Места | Данные |
|----------|-------|--------|
| Payroll period/calc | `payroll_service.py` vs `api_miniapp_legacy.py` | same formulas, legacy not mounted for routes |
| Team progress | `applyTeamProgressPayload` vs `recalcTeamStats()` | API vs `INCOME_HISTORY` |
| Teams load | `loadTeamsDomain` vs `loadTeamDashboard` | same endpoint |
| Income representation | Zone A `INCOME_HISTORY` vs Zone B screen VM | same DB, two client stores |
| Requisites | `PAYMENT_REQUISITES` + `incomeVm.requisites` | `syncIncomeVmRequisites` dual-write |

---

## 17. Race Conditions

**Подтверждено кодом:**

1. Bootstrap + `go("stats")` + `prefetchScreenRoutes` — parallel `loadScreenData`
2. `__criticalBootstrapPromise` cleared in `finally` — re-entry race
3. Router critical + lazy: screen VM + `loadIncomeHistoryDomain` parallel (admin income)
4. `applyScreenPayload` triple-write: legacy + Store + QueryClient
5. Admin optimistic `INCOME_HISTORY.unshift` vs async `loadIncomeHistoryDomain`
6. Poll 5s overlaps with `loadScreenData(..., force:true)`
7. `loadQuery` force breaks in-flight dedupe — last writer wins
8. `refreshAfterIncomeDelete` — parallel forced reloads

Детали — [TASK_J_K_cache_background.md](./TASK_J_K_cache_background.md) § Race Conditions.

---

## 18. Knowledge Graph

```
income_entries
├─ используется в: payroll_service, teams_repo metrics, analytics VM, INCOME_HISTORY (admin)
├─ изменяется через: create_income, approve/reject, delete
├─ отображается в: OperatorIncomeView (VM), AdminAnalyticsView (legacy), Profile notifications
├─ участвует в расчётах: approved_amount, team total, operator_period_calc.revenue
└─ влияет на: miniapp_operator_payouts materialization, admin_notifications

operators
├─ используется в: OPS global, team_members, payroll, leaderboard
├─ изменяется через: operator_routes CRUD
├─ отображается в: project, stats, payroll, income picker
└─ зависит от: app_users, miniapp_team_members

miniapp_teams / goals
├─ используется в: team-dashboard, stats VM, owner UI
├─ изменяется через: team_routes, goal_routes
└─ метрики: teams_repo SQL (standard/alt/kpi, membership window)

PAYMENT_REQUISITES
├─ API: requisite_routes
├─ frontend: appData.js, income VM sync
└─ guard: get_active_payment_requisite on income create
```

---

## 19. Mermaid Diagrams

### Архитектура

```mermaid
flowchart TB
  subgraph clients [Clients]
    TG[Telegram Mini App JS]
    BOT[Telegram Bot]
  end
  subgraph web [Flask main_web.py]
    SNAP[snapshot_cache]
    API[api_miniapp Blueprint]
    LEG[income_legacy_bridge]
    LEGFILE[api_miniapp_legacy.py]
  end
  subgraph layers [Backend layers]
    R[routes/]
    S[services/]
    REPO[repositories/]
    PG[app.db.pg]
  end
  DB[(PostgreSQL)]
  TG --> API
  API --> R --> S --> REPO --> PG --> DB
  R --> LEG --> LEGFILE
  BOT --> S
  SNAP --> API
```

### Поток дохода (operator)

```mermaid
sequenceDiagram
  participant UI as OperatorIncomeView
  participant API as POST /income
  participant L as api_miniapp_legacy
  participant DB as income_entries
  participant VM as screens/income
  UI->>API: iSave payload
  API->>L: create_income
  L->>DB: INSERT
  L-->>UI: ok entry
  UI->>VM: refreshOperatorIncomeScreen
  VM-->>UI: income_screen_payload
```

### Кэш-стек

```mermaid
flowchart LR
  B[Browser QueryClient] --> H[HTTP GET]
  H --> SN[snapshot disk]
  SN --> RT[route handler]
  RT --> SC[screen_view_cache]
  RT --> PR[payroll file cache]
  SC --> SQL[(PostgreSQL)]
  PR --> SQL
```

### Зоны данных frontend

```mermaid
flowchart TB
  subgraph zoneB [Zone B Operator VM]
    SI[screen:income]
    SS[screen:stats]
    SP[screen:profile]
  end
  subgraph zoneA [Zone A Admin Legacy]
    IH[INCOME_HISTORY]
    OPS[OPS/MODELS]
  end
  subgraph zoneC [Zone C Notifications]
    AP[S.adminPaymentApprovals]
    NA[NotificationApi]
  end
  API[Backend APIs] --> zoneB
  API --> zoneA
  API --> zoneC
```

---

## 20. LLM Handoff Package

### Что это за система

OF Bot — monolith Flask + Telegram bot. Mini App frontend на legacy globals `S` + новый слой `MiniAppStore`/`MiniAppQueryClient`. Backend: routes → services → repositories → PostgreSQL.

### Роли

- **owner** — hardcoded telegram IDs; dashboard mock; agency goals; all teams
- **teamlead/admin** — permissions в `miniapp_admin_settings`; scoped teams
- **operator** — income/shifts/profile; **first render на screen VM**, не на `INCOME_HISTORY`

### Бизнес-правила (код)

1. `alt`/`kpi`/`submit_for_review` → `pending_admin`
2. Standard OCR match → auto `approved`; mismatch → `review_required` без insert
3. Без смены operator может только `late_income`
4. Реквизит: server `get_active_payment_requisite` OR 409
5. Team revenue total = standard + alt (KPI count отдельно)
6. Payroll base ≠ revenue (model % split)
7. Net profit = approved − payroll_current − expenses (analytics VM)

### Формулы (ссылки)

- Revenue aggregates: `income_repo.income_totals`
- Team: `team_service._team_payload`
- Payroll: `payroll_service.operator_period_calc`
- Analytics finance: `miniapp_view_models._analytics_period_payload`

### Скрытые связи

- `api_miniapp_legacy.py` жив, но не blueprint — только bridge
- Две goal systems (per-team + goal_id=1) обе активны
- TZ mismatch: payroll Moscow, analytics UTC, team-dashboard local date
- `persistState` отключён — нет localStorage recovery
- Owner dashboard — static, вне VM pipeline
- Stage4 analytics API без UI reference в static miniapp

### Точки входа для изменений

| Задача | Куда смотреть |
|--------|---------------|
| Новый operator экран | `screen_routes.py`, `miniapp_view_models.py`, `router.js`, `domainRegistry.js` |
| Новый API | `app/web/routes/`, `services/`, `repositories/` |
| Income business rules | `api_miniapp_legacy.create_income` (через bridge) |
| Admin analytics | `AdminAnalyticsView.js` + `_analytics_period_payload` |
| Payroll | `payroll_service.py`, `payroll_routes.py` |
| Права | `access.py`, `admin_permissions.py`, `miniapp_auth.py` |

### Риски (из кода, не гипотезы)

- Parallel loaders → stale UI (см. §17)
- Dual payroll calc in legacy file
- `INCOME_HISTORY` до 5000 записей — admin client weight
- Core DB schema не в репо — миграции только miniapp tables

### Файлы для углубления

1. [TASK_A_L_architecture_dependencies.md](./TASK_A_L_architecture_dependencies.md)
2. [TASK_B_database.md](./TASK_B_database.md)
3. [TASK_C_api.md](./TASK_C_api.md)
4. [TASK_D_I_frontend_state.md](./TASK_D_I_frontend_state.md)
5. [TASK_E_F_revenue_income.md](./TASK_E_F_revenue_income.md)
6. [TASK_G_H_payroll_analytics.md](./TASK_G_H_payroll_analytics.md)
7. [TASK_J_K_cache_background.md](./TASK_J_K_cache_background.md)

---

*Документ сгенерирован из reverse-engineering subagents, июнь 2026. Код не изменялся.*
