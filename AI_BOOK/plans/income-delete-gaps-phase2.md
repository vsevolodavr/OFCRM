# План Phase 2: Пробелы Удаления, Зарплата, Аналитика

Контекст: `/opt/OFBOT`, БД `ofbot_clone_db`. Не трогать `/opt/of_bot_main` без отдельной команды.
Сверка: исходный план `income-delete-analytics-plan` + фактический код после первой итерации.

---

## 1. Что уже сделано (Phase 1)

| Область | Статус |
|--------|--------|
| `can_delete_income` + toggle в Project | ✅ |
| `income_delete_service` + `POST /income/<id>/delete` | ✅ |
| Hard delete: entry, events, notifications, screen (все типы с proof) | ✅ |
| Cancel-approve → общий helper | ✅ |
| Delete expense + permission | ✅ |
| Journal/profile delete, 2 confirm (базово) | ✅ |
| Screen viewer через subpage stack | ✅ (частично — см. риски) |
| Agency goal «Сегодня: …» | ✅ |
| Online chip → список OPS online | ✅ (не идентичен Project→Shifts SHIFT_ACTIVE_SESSIONS) |
| Expense filter sheet + filtered total (analytics) | ✅ (не popover как журнал) |
| Split backend + standard UI checkbox | ✅ (частично) |
| Operators API `total_earned` | ✅ |
| Model chart legend с суммами | ✅ |
| Admin profile: журнал/реквизиты вверху | ✅ |

---

## 2. Что НЕ реализовано или сделано неполно

### 2.1 Критично: пересчёт зарплаты после удаления

**План:** после delete пересчитать pending payroll; для paid — adjustment с минусом.

**Факт:** `hard_delete_income_payload` не вызывает `sync_operator_period_adjustments`, `_refresh_pending_operator_payout_row`, `materialize_*`.

**Причина:** Phase 1 сфокусировался на удалении строки дохода и UI refresh (`loadPayroll` только перечитывает API). Логика payroll живёт отдельно; positive adjustment уже есть, negative — нет.

**Следствие (пример: доход 14-го удалён 18-го):**
- Live-аналитика/цели — уменьшатся.
- Pending payout за 1–15 может остаться со старой суммой до ручного bulk/sync.
- Paid payout не меняется; минус-adjustment не создаётся.

### 2.2 Payroll: детализация базы в UI выплат

**План:** в карточках ЗП показывать breakdown: standard / alt / requisites / KPI count по моделям.

**Факт:** `operator_period_calc` уже возвращает `model_payout_details`; UI в `AdminPayrollView` показывает только «Доход · база · бонус».

**Причина:** backend data есть, frontend не подключён.

### 2.3 Project: профиль оператора и модели

**План:** all-time + breakdown standard/alt/kpi в sheet «Проект → оператор»; «Всего внесено» live.

**Факт:** список операторов мапит `total_earned` из API ✅; `showOpProfileSheet` всё ещё «Доход в месяц» (`op.earned`). Модели: `apiModelToUi` не тянет backend aggregate — `alltime_earned` из кэша.

**Причина:** не расширен summary endpoint / не обновлён sheet UI.

### 2.4 Команда → оператор: «По моделям»

**План:** детализация по типам внутри модели; блок под «Цель»; убрать дубль с donut типов.

**Факт:** `buildOpStatsHtml` — modelShare только сумма+%, блок внизу после donut типов.

**Причина:** не рефакторили `collectOpStatsViewModel` / layout.

### 2.5 Split-check (полнота)

| Требование | Статус |
|-----------|--------|
| Checkbox standard **и alt** | ❌ только standard в UI |
| Popover только команда | ✅ backend validate |
| Голубая карточка уведомления | ❌ kind=split в dataActions, стили в ProfileView нет |
| Delete после approve на split | ⚠️ можно удалить половинку по entry_id, вторая половина останется |
| Тесты split | ❌ |

**Причина:** минимальный MVP split без UI polish и group-delete.

### 2.6 Расходы

| Требование | Статус |
|-----------|--------|
| Фильтры как журнал (popover + chips) | ❌ sheet с checkbox |
| Delete в Salary → Расходы | ⚠️ через общий `renderExpensesRowsHtml` если подключён |
| AND/OR фильтры | ✅ логика есть |

### 2.7 UX профиля: кнопки вверху

**План:** owner, teamlead, **operator** — журнал/реквизиты над уведомлениями.

**Факт:** admin ✅; operator — кнопки внизу блока уведомлений.

### 2.8 Online список

**План:** тот же список, что Project → Смены (`SHIFT_ACTIVE_SESSIONS`).

**Факт:** `showOnlineOperatorsSheet` фильтрует `OPS.filter(o=>o.online)` — может расходиться с active sessions API.

### 2.9 Метрики «все live»

**Большинство** читают `income_entries` approved — OK после delete.

**Исключения (снимки / stale):**
- `miniapp_operator_payouts` pending/paid rows
- `INCOME_HISTORY` limit 5000 на клиенте для старых экранов
- team archive snapshots (если были)
- goal milestone sent flags

### 2.10 Тесты и smoke

**План:** flows delete, team totals, payroll pending/paid adjustment, split, expenses.

**Факт:** один тест `test_income_delete_permission_and_hard_delete`; pytest не гоняли (нет psycopg2 в env).

### 2.11 Отмена оператора → журнал

**План:** проверить: исходный платёж исчезает, остаётся cancel_history.

**Факт:** логика в `notification_routes` history + hard delete на approve — **должно работать**; нужен smoke, не автотест.

---

## 3. Архитектурное решение Phase 2 (без костылей)

### 3.1 Единый post-delete reconcile

Новый сервис `app/services/income_reconcile_service.py`:

```
hard_delete_income_entry* 
  → income_delete_service (как сейчас)
  → income_reconcile_service.reconcile_after_income_change(operator_id, model_id?, occurred_at)
       → refresh pending payout rows for affected semimonthly period(s)
       → sync_operator_period_adjustments (positive, как сейчас)
       → sync_operator_period_negative_adjustments (NEW) для paid periods
       → sync_model_period_adjustments / negative
```

Вызывать из:
- `hard_delete_income_payload`
- cancel-approve path (после delete)

Не дублировать в routes.

### 3.2 Pay guard

В `create_operator_payout_payload` / `bulk pay`:
- перед mark paid вызвать `_refresh_pending_operator_payout_row` от live `operator_period_calc`
- если live base < stored base → 409 `payout_stale_recalc_required` или silent refresh (решение: **always refresh** pending перед pay)

### 3.3 Operator/model summary API

`GET /api/miniapp/operators/<id>/income-summary` и аналог для models:
- `total_earned`, `standard_earned`, `alt_earned`, `kpi_count`
- optional `by_model[]` с type breakdown

Использовать в Project sheet, не client-side 5000 cap.

### 3.4 Split group integrity

- `meta_json.split.group_id` на обеих записях
- `hard_delete` / reject: по group_id удалять/отклонять обе
- approve: уже atomic в notification_service
- UI: one notification, blue theme, no per-half delete until approved (или group delete)

---

## 4. План работ по этапам

### Этап A — Payroll reconcile (приоритет 1)

1. `income_reconcile_service.py` + negative adjustment functions в `payroll_service.py`
2. Hook после hard delete и cancel approve
3. Refresh pending перед pay
4. Tests: delete reduces pending; delete after paid creates negative adjustment row
5. Update `SESSION.md`

**Файлы:** `income_delete_service.py`, `payroll_service.py`, `payroll_repo.py`, `notification_service.py`, `tests/test_business_flows.py`

### Этап B — UI зарплаты и Project analytics

1. `AdminPayrollView`: render `model_payout_details` + type lines (standard/alt/subtype)
2. Мелкая аналитика в payroll cards (operators list) — revenue by type
3. `showOpProfileSheet`: all-time + standard/alt/kpi
4. Models: `list_models` with aggregates or summary endpoint
5. `buildOpStatsHtml`: model block under goal, type breakdown per model, remove duplicate donut

**Файлы:** `AdminPayrollView.js`, `AdminProjectView.js`, `StatsView.js`, `operators_repo.py` / new route

### Этап C — Split + notifications polish

1. Split checkbox on alt flow
2. ProfileView + journal: blue split card, payload lines (total, half, partner)
3. Group delete/approve/reject
4. Tests split flow

**Файлы:** `OperatorIncomeView.js`, `ProfileView.js`, `income_split_service.py`, `notification_service.py`

### Этап D — Expenses + profile UX

1. Expense filters via `JournalFilterSheets` popover (reuse component)
2. Salary expenses tab: filtered total + delete
3. Operator `renderOpProfile`: top buttons row (journal + requisites if admin-only requisites hidden for op)
4. Online: use `SHIFT_ACTIVE_SESSIONS` same as AdminProjectView onlineBlock

**Файлы:** `AdminAnalyticsView.js`, `AdminProjectView.js`, `StatsView.js`, `dataActions.js`

### Этап E — Verification

1. Smoke checklist из исходного плана
2. Expand tests + CI note in SESSION
3. Restart `ofbot_web` on staging

---

## 5. Зависимости при правках (чеклист для агента)

| Изменение | Затронуть |
|----------|---------|
| `hard_delete_income_entry` | `notification_service` cancel approve, income routes, tests |
| `operator_period_calc` | payroll list, pay, bulk pay, reconcile |
| `mapAdminNotificationRow` | ProfileView, journal, approvals |
| `loadRealData` / `apiOpToUi` | Project, Stats, analytics |
| Split create | `api_miniapp_legacy` create_income, `income_split_service` |
| Expense filter state | `renderAnalytics`, `renderAnalyticsFinance`, salary expenses mount |

---

## 6. Критерии готовности Phase 2

- Удаление дохода за прошлый полумесяц уменьшает pending payout без ручного bulk.
- Удаление после paid создаёт видимый negative adjustment (или documented pay reversal flow).
- Project «Всего внесено» и профиль оператора показывают live all-time + breakdown.
- Split: голубое уведомление, alt+standard, group approve/reject/delete.
- Expenses: popover filters, filtered total, delete в analytics и salary.
- Operator/owner/teamlead: журнал/реквизиты над уведомлениями.
- Screen close → journal (subpage FAB).
- Tests green в CI env с psycopg2.

---

## 7. SESSION

После каждого этапа обновлять `/opt/OFBOT/SESSION.md` (10–20 bullets, без секретов).
