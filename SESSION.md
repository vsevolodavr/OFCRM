# SESSION LOG

Rules: `AI_BOOK/AI_OPERATIONS_GUIDE.md`

## 2026-05-25 — Касса: оплата и расформирование группы

### Исправлено
- `PayrollApi.bulkPay(kind, ids)` — раньше передавались только id, `kind` терялся → ни одна выплата не проходила.
- Кнопка **«Расформировать»** на карточке периода с досрочной группой (рядом с суммой) + внутри периода.
- Группа помечается тегом «Досрочно»; `bulk_pay` корректно обновляет `payload_json`.

### Deploy
- `systemctl restart ofbot_web`

---

## 2026-05-25 — Разделение чека: approve + журнал

### Исправлено
- Долет + галочка «разделить» больше не уходит как обычный долет (`split` разрешён при `late_income`).
- Approve split подтверждает **обе** строки по `group_id`, если в payload неполный `entry_ids`.
- Журнал: фильтр/тип **«Разделение»**, записи `split_income_record` / `split_history`, доли в метриках и `INCOME_HISTORY`.

### Deploy
- `systemctl restart ofbot_web`

---

## 2026-05-25 — Касса: досрочные выплаты пакетом

### Backend
- `POST /api/miniapp/payroll/bulk/materialize-early-batch` — общий `early_batch_id` в `payload_json` для выбранных получателей текущего периода.
- `POST /api/miniapp/payroll/bulk/cancel-early-batch` — удаление pending группы (запрет, если есть `paid`).
- `_serialize_bulk_payout_row` / `_decorate_payout_row`: `is_early`, `early_batch_id`, `can_cancel_batch`.

### UI
- Шапка зарплат и sheet: **Касса** (карточки оператора/модели — «К выплатам» без изменений).
- Текущий период: кнопка **Досрочно** → чекбоксы → **Зафиксировать выбранных**; после batch — период со всеми галочками, **Отменить группу**, оплата только **Выплатить выбранным**.
- История выплат: бейдж «· Досрочно» для early pending/paid.

### Deploy
- `systemctl restart ofbot_web` после тестов.

---

## 2026-05-25 — ЗП / Проект / расходы (UX fix)

### Зарплаты (карточка оператора)
- Строка периода: только `{period} · внесено $X`; убраны «За всё время» и «К выплате».
- **База ЗП** = `accrued_base_amount` (0 если pending на текущий полумесяц, иначе live %).
- Вторая метрика: разбивка «За период: станд. / рекв. / KPI» (+ fallback из `INCOME_HISTORY`).
- Бейдж «Ожидает $X» без изменений.

### Проект → Операторы
- «ВСЕГО ВНЕСЕНО» синхронизируется из журнала (`syncOperatorAlltimeFromHistory`).
- Профиль: только all-time + стандарт/реквизиты/KPI (без «в месяц»).
- `goPage('project')` вызывает `loadRealData()` перед рендером.

### Расходы
- Аналитика → Финансы: расходы только числом (без фильтров и «Список расходов»).
- Зарплаты → Расходы: фильтры, doughnut по типам, список, удаление.

### Deploy
- `systemctl restart ofbot_web` (staging).

---

## 2026-05-25 — UI/analytics batch (payroll recalc on delete **not** touched)

### Fixes
- Journal profile: split shell/load, explicit `window.openAdminJournal` / `openOperatorJournal`.
- Expense delete: `POST /api/miniapp/expenses/<id>/delete`, clearer API errors.
- Models/operators all-time totals from DB aggregates on list API.

### Delivered
- Delete income/expense UI + permissions; split check (standard + alt), blue split cards in approvals.
- Group hard-delete for split `group_id`.
- Project operator/model profile income breakdown; salary cards mini-analytics; payout period type lines.
- Team operator stats: «По моделям» under goal with per-type lines; removed duplicate donut.
- Analytics expenses: journal-style popover filters, filtered total, list + delete in salary tab.
- Online list from `SHIFT_ACTIVE_SESSIONS`; agency goal date already present.
- Operator profile: journal/history buttons above notifications.

### Deferred (by user request)
- Auto payroll reconcile after income delete (pending/paid adjustments).

### Smoke
- Restart `ofbot_web` on staging; hard-refresh miniapp cache.
- Journal open from profile (admin + operator).
- Expense delete with `can_delete_income` enabled.
- Split create → blue approval → approve/reject.
