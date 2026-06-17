# TASK G + H — Payroll & Analytics

> Источник: reverse-engineering subagent `5f6b819c-9436-4bca-8e90-af85bf83d011`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

## Section 7 — Salary / Payroll

### Architecture (data flow)

| Layer | Path | Role |
|---|---|---|
| Routes | `/opt/of_bot_main/app/web/routes/payroll_routes.py` | REST: `/payroll/me`, `/payroll/summary`, `/payroll/operators`, `/payroll/models`, bulk pay, history, bonuses |
| Screen VM | `/opt/of_bot_main/app/web/routes/screen_routes.py` → `salary_screen_payload` | `GET /screens/salary` |
| Service | `/opt/of_bot_main/app/services/payroll_service.py` | Periods, formulas, materialization, payouts |
| Summary | `/opt/of_bot_main/app/services/miniapp_summary_service.py` | `operator_payroll_summary_payload`, `payroll_summary_from_cached_payloads` |
| View model | `/opt/of_bot_main/app/services/miniapp_view_models.py` | `salary_screen_payload`, `profile_screen_payload` |
| Admin UI | `/opt/of_bot_main/app/web/static/miniapp/views/admin/AdminPayrollView.js` | `renderSalary()` |
| Operator UI | `/opt/of_bot_main/app/web/static/miniapp/views/operator/OperatorProfileView.js` | Payroll block in profile (not salary page) |
| Repo | `/opt/of_bot_main/app/repositories/payroll_repo.py` | Payout rows, defaults, revenue-by-model SQL |

---

### Timezone & periods

**Payroll TZ:** env `PAYROLL_TIMEZONE` (default `"Europe/Moscow"`). Fallback UTC+3.

```17:33:/opt/of_bot_main/app/services/payroll_service.py
PAYROLL_TIMEZONE = os.getenv("PAYROLL_TIMEZONE", "Europe/Moscow")
...
def payroll_now(dt: datetime | None = None) -> datetime:
    payroll_tz = payroll_timezone()
    now = dt or datetime.now(payroll_tz)
```

**Semimonthly periods** (`payroll_period_for`):

| Calendar day (payroll TZ) | `period_no` | `label` | `from` / `to` |
|---|---|---|---|
| 1–15 | 1 | `1-15 MM.YYYY` | 1st 00:00:00 – 15th 23:59:59 |
| 16–last | 2 | `16-{last_day} MM.YYYY` | 16th 00:00:00 – last day 23:59:59 |

Bounds converted to UTC before SQL (`start.astimezone(timezone.utc)`).

**Period discovery:**
- Default: current + 6 previous (`previous_payroll_periods`)
- Extended: any period containing approved `standard`/`alt` `occurred_at` for operator/model (`operator_income_payroll_periods`, `model_income_payroll_periods`)

**Late income:** `late_income_month_bounds` / `validate_late_income_occurred_at` use payroll TZ; future datetimes rejected.

---

### Core formulas

**Rounding:** `_money_round` = `Decimal` quantize `0.01`, `ROUND_HALF_UP`.

#### Operator accrual (`operator_period_calc`)

**Revenue (period):**
```sql
SUM(amount) FROM income_entries
WHERE operator_id=? AND status='approved'
  AND entry_type IN ('standard','alt')
  AND occurred_at BETWEEN period.from AND period.to
```

**Base (salary):** sum over models:
```
payout_amount = model_revenue × payout_percent
base_amount = Σ payout_amount
```
- `payout_percent` from `miniapp_operator_model_payout_settings` (override), else join fallback from `list_operator_revenue_by_model`
- Models with `pct <= 0` or `revenue <= 0` skipped

**Also computed:** `period_standard_earned`, `period_alt_earned`, `period_kpi_count`, alltime totals, `goal_amount` / `goal_period_total` / `goal_reached` via `teams_repo.get_operator_active_goal_state`.

**Defaults:** operator-model `0.20`, model `0.25` (`payroll_repo.DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT`, `DEFAULT_MODEL_PAYOUT_PERCENT`).

#### Model accrual (`model_period_calc`)

```
revenue = SUM(approved standard+alt) for model in period
total_amount = revenue × payout_percent   -- from miniapp_model_payout_settings
```

#### Bonus on payout (`_operator_payout_bonus_amount`)

| `bonus_mode` | Formula |
|---|---|
| `percent` | `bonus = revenue_amount × bonus_value` (`bonus_value` ∈ (0, 1]) |
| `fixed` | `bonus = bonus_value` |
| other | stored `bonus_amount` |

**Display:** `total_amount = base + bonus`; operator view hides bonus (`for_operator=True`).

#### Payout row decoration

- Operator: `base` = live `operator_period_calc.base_amount`; `revenue` = live calc
- Model: `base` = stored `base_amount` or `total - bonus`
- `operator_visible_amount` = base only

---

### Materialization & reconciliation

**`materialize_operator_payroll_periods`:** INSERT pending row into `miniapp_operator_payouts` if no semimonthly row for period and `total_amount > 0`.

**`sync_operator_period_adjustments`:** After paid payout, if live target > paid + pending → INSERT/UPDATE `semimonthly_adjustment` row with `owed = target - paid_total - pending_non_adj`.

**`reconcile_operator_payroll_after_income`:** Called after income approve/delete/split — runs materialize + sync for operator.

**Pending refresh:** `_refresh_pending_operator_payout_row` recalculates base/bonus/total from live calc.

---

### API routes (`payroll_routes.py`)

| Route | Permission | Payload function |
|---|---|---|
| `GET /payroll/me` | auth | `my_operator_payroll_payload` (materializes, decorates payouts) |
| `GET /payroll/summary` | admin: `can_manage_payroll` else operator | admin: cached compact summary; operator: `operator_payroll_summary_payload` |
| `GET /payroll/operators` | `can_manage_payroll` | cached `list_operator_payroll_payload` |
| `GET /payroll/models` | `can_manage_payroll` | cached `list_model_payroll_payload` |
| `POST /payroll/operators/:id/pay` | admin | `create_operator_payout_payload` → status `paid` |
| `PUT .../bonus` | admin | `assign_operator_payout_bonus_payload` |
| `GET/POST /payroll/bulk*` | admin | bulk list/pay/materialize early |

**Cache:** in-memory + `/tmp/ofbot_payroll_cache/{operators,models}.json`, TTL `PAYROLL_CACHE_TTL_SECONDS` (default 900s).

---

### View models

#### `salary_screen_payload` (`miniapp_view_models.py`)

- **Admin:** `payroll_summary_from_cached_payloads` → `operators[]`, `models[]`, `totals.operators_current` = Σ `base_amount`, `models_current` = Σ `total_amount`
- **Operator:** `operator_payroll_summary_payload` — **does not materialize** (`materialize_operator_periods_fn` deleted); live `operator_period_calc(operator_id, payroll_period_for())`

#### `operator_payroll_summary_payload` (`miniapp_summary_service.py`)

Returns `{ payroll: calc, payouts: rows }` — last paid payout, `operator_visible_amount = base_amount`.

#### Profile VM (`profile_screen_payload` → `profile_summary_payload`)

Operator branch includes:
- `payroll` / `payouts` from `operator_payroll_summary_payload`
- `operator_stats` from `_operator_income_analytics(operator_id)` (month bounds, not payroll period)

---

### Display locations

#### Admin — `AdminPayrollView.js` (`renderSalary`)

Source: `getSalaryScreenVm()` → `/screens/salary`.

| UI metric | VM field | Client formula |
|---|---|---|
| Header current revenue | `revenue_amount` | Σ per tab |
| Header current ЗП | `base_amount` (ops) / `total_amount` (mods) | Σ per tab |
| Previous period revenue | `previous_period_revenue` | Σ |
| Previous period ЗП | `previous_period_total` | Σ |
| Operator card earned | `revenue_amount` | direct |
| Operator card к выплате | `base_amount ?? total_amount` | direct |
| OnlyFans / Crypto / KPI | `period_standard_earned`, `period_alt_earned`, `period_kpi_count` | direct |
| Pending badge | `pending_payouts_total`, `pending_payouts_count` | direct |
| Model card | `revenue_amount`, `payout_percent`, `total_amount` | `pct` shown as `Math.round(pct*100)%` |

#### Operator — `OperatorProfileView.js`

| UI | Source |
|---|---|
| Текущая выплата | `payroll.operator_visible_amount ?? base_amount ?? total_amount` |
| Доход | `revenue_amount` |
| Period label | `period_label` |
| Payout history | `payroll.payouts` / `profileVm.payouts` |
| Also synced to `MY_PAYROLL` via `dataActions.js` | `/payroll/me` or screen load |

---

## Section 8 — Analytics Map

### A. Admin analytics screen (`_analytics_period_payload`)

**Entry:** `GET /screens/analytics?period=` → `analytics_screen_payload` → `_analytics_period_payload`  
**File:** `/opt/of_bot_main/app/services/miniapp_view_models.py`  
**Auth:** `scope.is_admin` only.

#### Period bounds (`_period_bounds`) — UTC calendar

| `period` | `from` / `to` |
|---|---|
| `today` | UTC today |
| `yesterday` | UTC yesterday |
| `week` | UTC Monday → today |
| `prevmonth` | full previous calendar month |
| default / `month` | 1st of UTC month → today |

**Note:** `AdminAnalyticsView.js` UI labels include `alltime` / `custom`; backend `_period_bounds` has **no** handlers for those — they fall through to current-month behavior.

#### Approved income filter

```sql
WHERE COALESCE(ie.occurred_at, ie.created_at) >= start_ts
  AND COALESCE(ie.occurred_at, ie.created_at) < end_ts
  AND ie.status='approved'
```
Bounds: `inclusive_date_range_bounds` (naive local midnight, no explicit TZ).

#### Metrics

| Metric | Source | Formula |
|---|---|---|
| `totals.approved_amount` | `income_repo.income_totals` | `SUM(amount) FILTER (status='approved')` |
| `totals.approved_count` | same | `COUNT(*) FILTER (status='approved')` |
| `totals.avg_per_day` | Python | `round(approved_amount / days)`; `days` = inclusive date span |
| `daily[]` | `income_repo.income_daily_totals` | per-day `SUM(amount)`, `COUNT(*)` |
| `finance.payroll_total` | `payroll_summary_from_cached_payloads` | `operators_current + models_current` (current semimonthly accrual, not historical) |
| `finance.expense_total` | `income_repo.expense_totals` on `miniapp_expenses` | `SUM(amount)` in period |
| `finance.ad_expense_total` | same | `SUM` where `expense_type='Реклама'` |
| `finance.net_profit` | Python | `approved_amount - payroll_total - expense_total` |
| `finance.margin_percent` | Python | `round(net_profit / approved_amount * 100)` if revenue > 0 |
| `finance.expense_ratio_percent` | Python | `round(expense_total / approved_amount * 100)` |

#### Display — `AdminAnalyticsView.js` `renderAnalyticsFinance()`

| UI label | VM path |
|---|---|
| Общая выручка | `totals.approved_amount` |
| Ср. в день | `totals.avg_per_day` |
| Лучший / худший день | client from `vm.daily` |
| Прогноз месяца | client `_financeForecast` |
| ПРИБЫЛЬ | `finance.net_profit` + `margin_percent` |
| ФОТ | `finance.payroll_total` |
| РАСХОДЫ | `finance.expense_total` + `expense_ratio_percent` |
| Выручка по дням chart | `vm.daily` |
| Доход по моделям / типам | client-side from `INCOME_HISTORY` (`getApprovedEntries`) |

**Operators / Models tabs:** client-only aggregation from `INCOME_HISTORY` + team goal targets — **not** `_analytics_period_payload`.

---

### B. Team dashboard (`teams_overview_payload`)

**Route:** `GET /api/miniapp/team-dashboard` → `team_routes.py`  
**Service:** `/opt/of_bot_main/app/services/team_service.py`  
**UI:** `/opt/of_bot_main/app/web/static/miniapp/views/shared/StatsView.js` (`loadTeamDashboard`, `renderOwnerStatsPageV2`)

**Default period:** `teams_repo.current_month_bounds()` — uses `date.today()` (server local date), full calendar month.

**Per-team period:** active goal `date_from` / `date_to` if set (`_goal_period_bounds`).

#### Team-level metrics (`teams_repo.list_team_period_metrics`)

```sql
standard_amount = SUM(standard amounts)
alt_amount      = SUM(alt amounts)
kpi_count       = COUNT(kpi)
FROM income_entries ie
JOIN miniapp_team_members tm ON ie.operator_id = tm.operator_id
  AND ie.occurred_at >= tm.joined_at
  AND (tm.left_at IS NULL OR ie.occurred_at <= tm.left_at)
WHERE status='approved' AND occurred_at in [start_ts, end_ts)
GROUP BY team_id
```

**Derived in `_team_payload`:**
- `total_amount = standard_amount + alt_amount`
- `goal_percent = round(total / goal_amount * 100)`
- `remaining_amount = max(0, goal_amount - total)`
- `avg_per_day = round(total / days_elapsed)` (`_goal_days_elapsed` uses UTC today)
- `best_day` / `worst_day` / `daily[]` from `list_team_daily_totals`

#### Operator member metrics (`list_operator_period_metrics`)

Same standard/alt/kpi split per `operator_id` in goal period (no membership window).

#### KPI done (`list_operator_kpi_fact`)

`COUNT(*)` per `operator_id`, `entry_subtype` where `entry_type='kpi'`.

#### Owner stats UI (`StatsView.js`)

| Display function | Formula / source |
|---|---|
| `teamDone(team)` | `team.metrics.total_amount` |
| `teamMemberDone(op)` | `metrics.standard_amount + metrics.alt_amount` |
| `ownerAgencyGoalV3()` | sums across teams from dashboard payload |
| Team cards | `metrics.standard_amount`, `alt_amount`, `kpi_count` / `kpi_target_total` |
| Operator rows | `ownerTeamMemberDoneV2`, `target_amount`, rank by done |

**Stats screen VM** (`stats_screen_payload`): also attaches `team_progress`, `operator_progress`, `income_analytics` (`_operator_income_analytics` over goal period) for non-admin.

---

### C. Operator income analytics (`_operator_income_analytics`)

**File:** `/opt/of_bot_main/app/services/miniapp_summary_service.py`  
**Used in:** profile VM, stats VM, `profile_summary_payload.operator_stats`

| Field | Source |
|---|---|
| `total` | `income_totals` approved in period |
| `previous_total` | same for equal-length window before period |
| `change_percent` | `round((total/prev_total - 1)*100)` |
| `daily`, `by_model`, `by_type`, `kpi_counts` | respective `income_repo.*` |
| Default period | `_month_bounds()` UTC month-to-today |

---

### D. Insights system

**Frontend:** `/opt/of_bot_main/app/web/static/miniapp/insights/`  
**Visibility:** `insightVisibility.js` — owner: leaderboard+achievements+risk (agency); teamlead: team scope; operator: leaderboard+achievements.

| Section | API | Service | Key metrics |
|---|---|---|---|
| **Leaderboard** | `GET /api/miniapp/leaderboard?period&scope&team_id` | `leaderboard_service.py` + `leaderboard_repo.period_income_rows` | `amount_total`, `standard_amount`, `alt_amount`, `kpi_count`, `best_check`, `shifts_worked`, `amount_per_shift`, `gap_to_next_rank`, `gap_to_top3` |
| **Achievements feed** | `GET /api/miniapp/activity/feed` | `activity_service.py` | Filtered `ACHIEVEMENT_EVENT_TYPES` from `activity_repo` |
| **Best checks** | `GET /api/miniapp/insights/best-checks` | `insight_best_check_service.py` + `insight_best_check_repo.best_check_holder` | Max single `standard`/`alt` check per scope × (`alltime`, `month`, `prev_month`) × (`team`, `agency`) |
| **Risk** | `GET /api/miniapp/risk/summary` | `risk_service.py` + `risk_repo` | `days_no_kpi >= 3`, `days_no_sales >= 1`, `close_to_goal` (remaining ≤ max(50, 10% target)) |

**Leaderboard periods** (`leaderboard_service._period_bounds`):
- `day` / `24h`: rolling 24h UTC timestamps
- `week`: UTC Monday → today
- `month`: 1st → today

**Leaderboard SQL ranking:** `ORDER BY amount_total DESC, kpi_count DESC, best_check DESC`

**Momentum (stage4 only):** see below.

---

### E. Stage4 analytics (separate API)

**Route:** `GET /api/miniapp/stage4/analytics?period=day|week|month`  
**Files:** `stage4_analytics_routes.py`, `stage4_analytics_service.py`, `stage4_analytics_repo.py`  
**Client:** `TeamApi.stage4Analytics` defined; **no view file references found**.

| Metric | SQL / formula |
|---|---|
| `heatmap[hour]` | `hourly_sales`: per-hour sales count, amount, kpi |
| `operators[].amount_total` | `operator_period_rows` income CTE |
| `operators[].shift_minutes` | closed `shift_sessions` sum `duration_minutes` |
| `operators[].efficiency_per_hour` | `amount_total / (shift_minutes/60)` |
| `operators[].best_check` | `MAX(amount)` standard/alt |
| `operators[].growth_pct` | vs `previous_operator_amounts` prior equal span |
| `operators[].momentum` | `growing` if amount > prev×1.08; `down` if < prev×0.85; else `stable`/`quiet` |
| `operators[].streak` | consecutive KPI days from `operator_daily_kpi_rows` |
| `mvp` | rank 1 operator |

---

### F. Legacy / alternate analytics endpoints

| Route | Function | Notes |
|---|---|---|
| `GET /analytics/summary` | `analytics_summary_payload` | Month-only admin summary (no finance block) |
| `GET /screens/stats` | `stats_screen_payload` | Teams + operator progress, not admin finance |

---

### Timezone summary (facts)

| Subsystem | TZ basis |
|---|---|
| Payroll periods | `PAYROLL_TIMEZONE` (default Europe/Moscow) |
| `_analytics_period_payload` | `datetime.now(timezone.utc).date()` |
| Team dashboard default month | `date.today()` (server local) |
| `inclusive_date_range_bounds` | Naive date midnight (no zone) |
| Leaderboard `day` | UTC rolling 24h |
| Stage4 `_date_range` | `date.today()` (server local) |

---

### File index

| Concern | Absolute path |
|---|---|
| Payroll routes | `/opt/of_bot_main/app/web/routes/payroll_routes.py` |
| Payroll service | `/opt/of_bot_main/app/services/payroll_service.py` |
| Payroll repo | `/opt/of_bot_main/app/repositories/payroll_repo.py` |
| Salary VM | `/opt/of_bot_main/app/services/miniapp_view_models.py` (`salary_screen_payload`) |
| Profile payroll VM | `/opt/of_bot_main/app/services/miniapp_summary_service.py` (`profile_summary_payload`, `operator_payroll_summary_payload`) |
| Admin payroll UI | `/opt/of_bot_main/app/web/static/miniapp/views/admin/AdminPayrollView.js` |
| Operator payroll UI | `/opt/of_bot_main/app/web/static/miniapp/views/operator/OperatorProfileView.js` |
| Analytics VM | `/opt/of_bot_main/app/services/miniapp_view_models.py` (`_analytics_period_payload`) |
| Admin analytics UI | `/opt/of_bot_main/app/web/static/miniapp/views/admin/AdminAnalyticsView.js` |
| Income SQL | `/opt/of_bot_main/app/repositories/income_repo.py` |
| Team metrics SQL | `/opt/of_bot_main/app/repositories/teams_repo.py` |
| Team service | `/opt/of_bot_main/app/services/team_service.py` |
| Team dashboard UI | `/opt/of_bot_main/app/web/static/miniapp/views/shared/StatsView.js` |
| Insights data | `/opt/of_bot_main/app/web/static/miniapp/insights/insightData.js` |
| Leaderboard | `/opt/of_bot_main/app/services/leaderboard_service.py` |
| Risk | `/opt/of_bot_main/app/services/risk_service.py` |
| Stage4 | `/opt/of_bot_main/app/services/stage4_analytics_service.py` |

[REDACTED]
