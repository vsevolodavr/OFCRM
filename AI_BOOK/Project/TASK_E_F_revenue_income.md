# TASK E + F — Business Process & Revenue Calculations

> Источник: reverse-engineering subagent `e20fa0e7-1fed-418d-bbff-710b0b50fce2`  
> Проект: `/opt/of_bot_main`  
> Правило: только факты из кода. STATUS: NOT FOUND / UNVERIFIED / TRACE INCOMPLETE — как в отчёте.

---

# Revenue / Income Reverse Engineering — `/opt/of_bot_main`

**Note:** There is no dedicated in-repo document titled "Section 6" / "Section 7". Business flow is implemented in code; formulas below are from actual source.

---

## 6. Business process: «внесение дохода» (operator income submit)

### End-to-end chain

```mermaid
sequenceDiagram
  participant UI as OperatorIncomeView.iSave
  participant API as IncomeApi.create
  participant Route as income_routes.create_income_route
  participant Bridge as income_legacy_bridge.create_income_handler
  participant Legacy as api_miniapp_legacy.create_income
  participant DB as income_repo.insert_income_entry
  participant VM as refreshOperatorIncomeScreen

  UI->>API: POST /api/miniapp/income (JSON payload)
  API->>Route: Flask route
  Route->>Bridge: create_income_handler()
  Bridge->>Legacy: legacy_create_income()
  Legacy->>DB: INSERT income_entries + events + notifications
  Legacy-->>UI: { ok, entry, status? }
  UI->>VM: loadScreenData("income", { force: true })
  VM->>VM: GET /api/miniapp/screens/income → income_screen_payload
```

| Step | File | Function | What happens |
|------|------|----------|--------------|
| 1 | `/opt/of_bot_main/app/web/static/miniapp/views/operator/OperatorIncomeView.js` | `iSave(submitForReview)` | Builds payload; KPI → `amount: 0`; alt reads PayPal/card/crypto fields |
| 2 | `/opt/of_bot_main/app/web/static/miniapp/api/incomeApi.js` | `create(payload)` | `POST /api/miniapp/income` |
| 3 | `/opt/of_bot_main/app/web/routes/income_routes.py` | `create_income_route()` | Delegates to bridge |
| 4 | `/opt/of_bot_main/app/services/income_legacy_bridge.py` | `create_income_handler()` | Passthrough to legacy |
| 5 | `/opt/of_bot_main/app/web/api_miniapp_legacy.py` | `create_income()` | Validation, OCR, status, DB insert |
| 6 | `/opt/of_bot_main/app/repositories/income_repo.py` | `insert_income_entry()` | SQL INSERT |
| 7 | `/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js` | `refreshOperatorIncomeScreen()` | `loadScreenData("income")` → `applyScreenPayload` |
| 8 | `/opt/of_bot_main/app/services/miniapp_view_models.py` | `income_screen_payload()` | Calls `income_summary_payload` + shift/requisites/KPI |
| 9 | `/opt/of_bot_main/app/web/routes/screen_routes.py` | `income_screen_route()` | `GET /api/miniapp/screens/income` |

### Frontend amount assembly (`iSave`)

**File:** `/opt/of_bot_main/app/web/static/miniapp/views/operator/OperatorIncomeView.js`  
**Function:** `iSave`  
**Callers:** UI buttons (save / submit for review)

```javascript
// standard: amt from input; kpi: historyAmt=0; alt: from paypal/card/crypto inputs
const payload = {
  model_name: S.incMod.name,
  entry_type: S.incType.id,        // "standard" | "alt" | "kpi"
  entry_subtype: subtypeLabel || "",
  amount: historyAmt,
  screen_token: S.incScreenToken || "",
  submit_for_review: !!submitForReview,
  late_income: !!S.lateIncomeMode,
  late_income_occurred_at: lateIncomeOccurredAt,
  split: !!(S.incSplit && (S.incType.id === "standard" || S.incType.id === "alt")),
  split_with_operator_id: S.incSplit ? (S.incSplitWith || "") : "",
};
```

After success (operator):

```javascript
await refreshOperatorIncomeScreen();  // → loadScreenData("income", { force: true })
refreshOperatorStatsScreen();         // stats VM refresh
```

---

## 7. REVENUE CALCULATION MAP

---

### A. Income entry amount & status (create)

#### A1. Amount validation

**File:** `/opt/of_bot_main/app/web/api_miniapp_legacy.py`  
**Function:** `create_income`  
**Inputs:** `amount`, `entry_type`  
**Outputs:** 400 errors or proceeds

```python
amount = float(d.get("amount") or 0)
if amount < 0:
    return error "amount_must_not_be_negative"
if entry_type != "kpi" and amount <= 0:
    return error "amount_must_be_positive"
# KPI may be amount=0 (frontend sends historyAmt=0)
```

**Stored amount:** raw `amount` → `income_entries.amount` (no server-side recalc except split).

#### A2. Auto-approval vs pending

**File:** `/opt/of_bot_main/app/web/api_miniapp_legacy.py`  
**Function:** `create_income`

```python
target_status = (
    "pending_admin"
    if entry_type in ("alt", "kpi") or (entry_type == "standard" and submit_for_review)
    else "approved"
)
```

| Type | Condition | Initial `status` |
|------|-----------|------------------|
| `standard` | OCR matched, not `submit_for_review` | `approved` |
| `standard` | OCR mismatch, not `submit_for_review` | **No insert** — returns `review_required` |
| `standard` | `submit_for_review=true` | `pending_admin` |
| `alt` | always | `pending_admin` |
| `kpi` | always (`amount` may be 0) | `pending_admin` |
| split | always | `pending_admin` (both halves) |

**Callers:** `create_income_route` → `create_income_handler` → `create_income`

#### A3. Standard OCR match formula

**File:** `/opt/of_bot_main/app/web/api_miniapp_legacy.py`  
**Function:** `_build_standard_income_ocr_review`

```python
entered_cents = _amount_to_cents(amount)
detected_cents = sum(_amount_to_cents(x) for x in detected_amounts)
matched = entered_cents > 0 and entered_cents == detected_cents
```

If `not matched and not submit_for_review` → return early `{ status: "review_required" }` (no DB row).

#### A4. Split amount

**File:** `/opt/of_bot_main/app/services/income_split_service.py`  
**Function:** `create_split_income_entries`  
**Inputs:** `total_amount`  
**Outputs:** two rows with `amount = half`

```python
half = round(float(total_amount) / 2.0, 2)
# meta.split.share = 0.5, meta.split.total_amount = total_amount
# each insert: amount=half, status="pending_admin"
```

**Callers:** `create_income()` when `split=true`

#### A5. Admin approval (status flip)

**File:** `/opt/of_bot_main/app/repositories/notifications_repo.py`  
**Function:** `approve_income_entry`

```sql
UPDATE income_entries SET status='approved', approved_at=now(), updated_at=now() WHERE id=%s
```

**File:** `/opt/of_bot_main/app/services/notification_service.py`  
**Function:** `approve_notification_payload`  
**Callers:** admin notification approve API  
**Side effects:** `reconcile_operator_payroll_after_income(operator_id)` after approve

**Split approval:** `/opt/of_bot_main/app/services/income_split_service.py` → `approve_split_notification` — approves all `entry_ids` in group.

**Activity fields on approve:**

```python
# notification_service._entry_activity_fields
amount = float(entry.get("amount") or 0)
kpi_count = 1 if entry_type == "kpi" else 0
```

---

### B. Late income («долет»)

#### B1. Server validation

**File:** `/opt/of_bot_main/app/services/payroll_service.py`  
**Function:** `validate_late_income_occurred_at`  
**Inputs:** `raw_late_dt`, optional `now`  
**Outputs:** `(occurred_at_utc, error, details)`

```python
parsed = parse_payroll_datetime(raw_late_dt)
if parsed_utc > now_utc:
    return None, "late_income_datetime_in_future", {...}
return parsed_utc, None, {...}
```

**Callers:** `create_income()` when `late_income=true`

#### B2. Late income bounds API

**File:** `/opt/of_bot_main/app/services/payroll_service.py`  
**Function:** `late_income_bounds_payload`  
**Formula:** `max_date = today` (payroll TZ), `min_date=""` (no lower bound enforced server-side on create)

**Route:** `/opt/of_bot_main/app/web/routes/income_routes.py` → `late_income_bounds_route`

#### B3. Frontend late validation

**File:** `/opt/of_bot_main/app/web/static/miniapp/views/operator/OperatorIncomeView.js`  
**Function:** `_validateLateIncomeDraft`

```javascript
if(dateVal > bounds.maxDate) → error
if(dateVal === bounds.maxDate && timeVal > bounds.maxTime) → error
return { ok:true, lateIncomeOccurredAt:`${dateVal}T${timeVal}` }
```

#### B4. Late income business rules in create

**File:** `/opt/of_bot_main/app/web/api_miniapp_legacy.py` → `create_income`

- Without open shift: only `late_income=true` allowed (operators)
- `meta["late_income"]=True`, `occurred_at` = validated override
- If auto-approved standard late income → info notification (`kind: late_income_info`, `require_action: false`)

**Income VM bounds (operator screen):**

```python
# miniapp_view_models.income_screen_payload
"min_date": (now - 7 days).isoformat()
"max_date": now.isoformat()
```

---

### C. SQL aggregates (`income_repo`)

**File:** `/opt/of_bot_main/app/repositories/income_repo.py`

#### C1. `income_totals(where_sql, params)`

```sql
SELECT COALESCE(SUM(amount) FILTER (WHERE status='approved'),0) AS approved_amount,
       COUNT(*) FILTER (WHERE status='approved') AS approved_count,
       COALESCE(SUM(amount) FILTER (WHERE status='pending_admin'),0) AS pending_amount,
       COUNT(*) FILTER (WHERE status='pending_admin') AS pending_count
FROM income_entries ie ...
```

**Inputs:** date/operator filters in `where_sql`  
**Outputs:** approved/pending sums (includes KPI amounts in `approved_amount` if amount>0)

**Callers:** `_operator_income_analytics`, `_analytics_period_payload`, `income_summary_payload`

#### C2. `income_totals_by_type`

```sql
COALESCE(SUM(ie.amount),0) AS amount, COUNT(*) AS count
... AND ie.status='approved'
GROUP BY entry_type
```

#### C3. `income_kpi_counts_by_subtype`

```sql
COUNT(*) AS count ... AND entry_type='kpi' AND status='approved'
GROUP BY entry_subtype
```

#### C4. `income_daily_totals`

```sql
COALESCE(SUM(ie.amount),0) AS amount
... AND status='approved'
GROUP BY COALESCE(ie.occurred_at, ie.created_at)::date
```

#### C5. Alt/standard split (team period)

**File:** `/opt/of_bot_main/app/repositories/teams_repo.py`  
**Functions:** `list_team_period_metrics`, `list_operator_period_metrics`

```sql
-- Team (membership window + occurred_at in range)
COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END),0) AS standard_amount,
COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END),0) AS alt_amount,
COUNT(*) FILTER (WHERE ie.entry_type='kpi') AS kpi_count
-- Only status='approved'
```

**Operator variant:** same CASE expressions on `income_entries` by `operator_id`.

**KPI done by subtype:**

```sql
-- teams_repo.list_operator_kpi_fact
COUNT(*) AS done_count ... entry_type='kpi' AND status='approved'
GROUP BY operator_id, entry_subtype
```

#### C6. Operator/model all-time splits

**File:** `/opt/of_bot_main/app/repositories/operators_repo.py`, `models_repo.py`

```sql
total_earned  = SUM(amount) WHERE entry_type IN ('standard','alt') AND status='approved'
standard_earned = SUM(amount) WHERE entry_type='standard' AND status='approved'
alt_earned      = SUM(amount) WHERE entry_type='alt' AND status='approved'
kpi_count       = COUNT(*) WHERE entry_type='kpi' AND status='approved'
```

---

### D. Team totals (`team_service`)

**File:** `/opt/of_bot_main/app/services/team_service.py`  
**Function:** `_team_payload`

```python
standard = _money(metric.get("standard_amount"))   # from teams_repo SQL
alt = _money(metric.get("alt_amount"))
kpi = int(metric.get("kpi_count") or 0)
total = standard + alt                           # KPI amounts NOT in total
goal_amount = _money(team_goal.get("goal_amount"))
percent = round(total / goal_amount * 100) if goal_amount > 0 else 0
kpi_goal = sum(sum(int(v or 0) for v in per_op.values()) for per_op in team_kpi_targets.values())
```

**Member metrics:**

```python
"metrics": {
    "standard_amount": _money(operator_metrics[op_id].standard_amount),
    "alt_amount": _money(operator_metrics[op_id].alt_amount),
    "kpi_count": int(operator_metrics[op_id].kpi_count),
}
```

**Daily avg:**

```python
# _team_daily_stats
"avg_per_day": round(total_amount / max(days_elapsed, 1))
```

**Callers:** `teams_overview_payload` → stats screen VM

#### Agency / global team goal (legacy goal_id=1)

**File:** `/opt/of_bot_main/app/repositories/goals_repo.py` → `get_team_total_for_period`

```sql
SELECT COALESCE(SUM(amount),0) AS total
FROM income_entries ie
JOIN miniapp_team_goal_operator_targets t
  ON t.operator_id=ie.operator_id AND t.goal_id=1 AND t.target_amount > 0
WHERE ie.status='approved' AND occurred_at in range
```

**File:** `/opt/of_bot_main/app/services/goal_service.py` → `get_team_goal_progress_payload`

```python
team_total = float(team_total_row.total)
expected = goal_amount * (days_elapsed / max(days_total, 1))
team_pct = round((team_total / goal_amount) * 100) if goal_amount > 0 else 0
tempo_pct = round(((team_total / expected) - 1) * 100) if expected > 0 else 0
```

**Agency breakdown:**

```python
# goals_repo.get_agency_breakdown_between
standard_amount = SUM(amount) FILTER (entry_type='standard')
alt_amount      = SUM(amount) FILTER (entry_type='alt')
kpi_count       = COUNT(*) FILTER (entry_type='kpi')
```

---

### E. Operator earned, spark, progress

#### E1. Backend operator analytics VM

**File:** `/opt/of_bot_main/app/services/miniapp_summary_service.py`  
**Function:** `_operator_income_analytics`

```python
total = income_repo.income_totals(...).approved_amount   # approved only
change_percent = round((total / prev_total - 1) * 100) if prev_total > 0 else None
# daily, by_model, by_type, kpi_counts from income_repo aggregates
```

**Operator progress fact:**

**File:** `/opt/of_bot_main/app/services/miniapp_view_models.py` → `_operator_progress_payload`

```python
fact = float(member.total or member.fact or 0)
if fact <= 0:
    fact = float(metrics.standard_amount or 0) + float(metrics.alt_amount or 0)
percent = min(round(fact / target * 100), 100) if target > 0 else 0
```

#### E2. Frontend `recalcOperator` (admin / legacy INCOME_HISTORY)

**File:** `/opt/of_bot_main/app/web/static/miniapp/actions/dataActions.js`  
**Function:** `recalcOperator(op)`  
**Callers:** `recalcAllData()`, `applyIncomeSummaryPayload`

**Early exit (operators with stats VM):**

```javascript
if(!S.isAdmin && statsVm?.income_analytics && op._uuid === vmOpId) return;
```

**Spark (daily earned, current month, approved only):**

```javascript
spark[d.getDate()-1] += Math.max(0, Number(h.amt||0));
// filter: status==="approved", same op.tg, occurred/created in current month
op.earned = spark.slice(0, DAY_OF_MONTH).reduce((a,b)=>a+b, 0);
op.prev_earned = sumEntriesAmount(getApprovedEntriesByExplicitRange(prevMonth));
// fallback: op.prev_earned = spark.reduce(...) * 0.87
```

**Inputs:** `INCOME_HISTORY` (admin zone), `_entryDate(h)` = `occurredAt || createdAt`  
**Outputs:** `op.spark[]`, `op.earned`, `op.prev_earned`

#### E3. `recalcAllData`

```javascript
OPS.forEach(op => { recalcOperator(op); syncOperatorAlltimeFromHistory(op); });
DB_OPS.forEach(op => { recalcOperator(op); syncOperatorAlltimeFromHistory(op); });
```

#### E4. `syncOperatorAlltimeFromHistory`

```javascript
if(t === "kpi"){ kpi += 1; return; }
if(t === "alt") alt += amt; else standard += amt;
op.alltime_earned = Math.max(apiTotal, standard + alt);
```

#### E5. Team spark rollup (admin)

**File:** `/opt/of_bot_main/app/web/static/miniapp/core/appData.js`

```javascript
getDailyTotals() = Array(DAY_OF_MONTH).fill(0).map((_,i) =>
  OPS.reduce((s,o) => s + (o.spark[i]||0), 0)
);
```

#### E6. Frontend team stats fallback (`recalcTeamStats`)

**File:** `/opt/of_bot_main/app/web/static/miniapp/core/appData.js`

```javascript
TEAM_TOTAL = goalEntries.reduce((s,e)=>s+Math.max(0, Number(e.amt||0)), 0);
TEAM_PCT = TEAM_GOAL > 0 ? Math.min(Math.round(TEAM_TOTAL/TEAM_GOAL*100),100) : 0;
EXPECTED_BY_NOW = TEAM_GOAL * (daysElapsed / max(daysTotal, 1));
TEMPO_PCT = EXPECTED_BY_NOW > 0 ? Math.round((TEAM_TOTAL/EXPECTED_BY_NOW-1)*100) : 0;
```

Skips if `MiniAppStore.getScreenVm("stats").team_progress` exists (server-authoritative).

---

### F. Payroll revenue (operator «внесено» vs payout base)

**File:** `/opt/of_bot_main/app/services/payroll_service.py`  
**Function:** `operator_period_calc`

```python
# revenue (deposited, approved, standard+alt, payroll period)
revenue = SUM(amount) WHERE status='approved' AND entry_type IN ('standard','alt')
          AND occurred_at BETWEEN period.from AND period.to

period_standard_earned = SUM(CASE entry_type='standard' THEN amount ELSE 0 END)
period_alt_earned      = SUM(CASE entry_type='alt' THEN amount ELSE 0 END)
period_kpi_count       = COUNT(*) FILTER (entry_type='kpi')

# payout base (NOT equal to revenue)
for each model with revenue > 0 and payout_percent > 0:
    payout_amount = model_revenue * pct
total_amount = round(sum(payout_amount))   # base_amount / operator_visible_amount
```

**Per-model SQL:** `/opt/of_bot_main/app/repositories/payroll_repo.py` → `list_operator_revenue_by_model`

**After approved income:** `reconcile_operator_payroll_after_income` → `materialize_operator_payroll_periods` + `sync_operator_period_adjustments`

**Analytics payroll total for net profit:**

**File:** `/opt/of_bot_main/app/services/miniapp_summary_service.py` → `payroll_summary_from_cached_payloads`

```python
payroll_total = sum(operators.base_amount or total_amount) + sum(models.total_amount)
```

---

### G. Net profit & margin (analytics)

**File:** `/opt/of_bot_main/app/services/miniapp_view_models.py`  
**Function:** `_analytics_period_payload`  
**Route:** `GET /api/miniapp/screens/analytics?period=...`

```python
approved_amount = income_repo.income_totals(approved_where).approved_amount
finance = _analytics_finance_totals(...)
net_profit = round(approved_amount - finance["payroll_total"] - finance["expense_total"])
margin_percent = round(net_profit / approved_amount * 100)  if approved_amount > 0 else 0
expense_ratio_percent = round(expense_total / approved_amount * 100)
avg_per_day = round(approved_amount / days)
```

**`_analytics_finance_totals`:**

```python
payroll_total = operators_current + models_current   # from payroll summary
expense_total = SUM(miniapp_expenses.amount) in date range
ad_expense    = SUM(amount) FILTER (expense_type='Реклама')
```

**Frontend display:** `/opt/of_bot_main/app/web/static/miniapp/views/admin/AdminAnalyticsView.js` → `renderAnalyticsFinance`

```javascript
totalRev = vm.totals.approved_amount
netProfit = finance.net_profit
margin = finance.margin_percent ?? round(netProfit / totalRev * 100)
```

**Important:** `approved_amount` sums **all** approved entry amounts (including KPI if amount>0). Admin UI breakdown filters `typeId !== "kpi"` for revenue-by-type charts.

---

### H. `income_legacy_bridge` (no formulas)

**File:** `/opt/of_bot_main/app/services/income_legacy_bridge.py`  
Pure re-export of legacy handlers:

- `create_income_handler()` → `api_miniapp_legacy.create_income`
- `upload_income_screen_handler`, `cancel_income_handler`, etc.

---

## Quick reference: where each number comes from

| Metric | Primary source | Formula |
|--------|----------------|---------|
| Entry `amount` | User input / split | Stored as-is; split: `round(total/2, 2)` |
| Approved revenue (period) | `income_repo.income_totals` | `SUM(amount) WHERE status='approved'` |
| Standard / alt split | `teams_repo` / `operators_repo` | CASE on `entry_type` |
| KPI count | SQL | `COUNT(*) WHERE entry_type='kpi'` |
| Team total | `team_service._team_payload` | `standard_amount + alt_amount` |
| Operator spark | `recalcOperator` (admin) or VM analytics (operator) | Daily sum approved amounts |
| Payroll revenue | `operator_period_calc` | `SUM(standard+alt approved in period)` |
| Payout base | `operator_period_calc` | `Σ(model_revenue × payout_percent)` |
| Net profit | `_analytics_period_payload` | `approved_amount - payroll_total - expense_total` |
| Margin % | `_analytics_period_payload` | `net_profit / approved_amount × 100` |

---

## Operator submit → VM refresh (post-create)

1. `create_income` inserts row; may set `approved` or `pending_admin`.
2. If `approved`: `reconcile_operator_payroll_after_income`.
3. `refreshOperatorIncomeScreen()` → `loadScreenData("income", { force: true })`.
4. `ScreenApi.load("income")` → `income_screen_payload` → `income_summary_payload` re-queries DB (`income_totals`, entries list).
5. `applyScreenPayload("income", payload)` updates models/shift/entries; **operators:** `skipRecalc: true` (no `recalcAllData` on income VM path).
6. `renderIncome()` re-renders from VM (`entries_recent`, `entries_today`, `totals.today.approved_amount`).

Pending entries appear in VM entries but **do not** count in SQL `approved_amount` until admin approves via `approve_notification_payload`.

[REDACTED]
