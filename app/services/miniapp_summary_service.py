"""Compact first-render payloads for miniapp pages."""

from datetime import date, datetime, timedelta, timezone

from app.db.date_range import (
    business_today_iso,
    entry_business_day,
    inclusive_date_range_bounds,
)
from app.db.pg import pg_one
from app.repositories import income_repo, operators_repo, payroll_repo, shift_repo
from app.services.notification_service import admin_notifications_payload, operator_notifications_payload
from app.services.payroll_service import (
    operator_period_calc,
    payroll_period_for,
)


def _today_iso() -> str:
    return business_today_iso()


def _month_bounds() -> tuple[str, str]:
    today = datetime.now(timezone.utc).date()
    first = date(today.year, today.month, 1)
    return first.isoformat(), today.isoformat()


def _range_where(date_from: str, date_to: str, *, operator_id: str | None = None) -> tuple[str, tuple]:
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    parts = ["COALESCE(ie.occurred_at, ie.created_at) >= %s", "COALESCE(ie.occurred_at, ie.created_at) < %s"]
    params: list = [start_ts, end_ts]
    if operator_id:
        parts.append("ie.operator_id = %s")
        params.append(operator_id)
    return f"WHERE {' AND '.join(parts)}", tuple(params)


def _approved_where(date_from: str, date_to: str, *, operator_id: str | None = None) -> tuple[str, tuple]:
    where_sql, params = _range_where(date_from, date_to, operator_id=operator_id)
    return where_sql + " AND ie.status='approved'", params


def _to_float(row: dict | None, key: str) -> float:
    try:
        return float((row or {}).get(key) or 0)
    except Exception:
        return 0.0


def _to_int(row: dict | None, key: str) -> int:
    try:
        return int((row or {}).get(key) or 0)
    except Exception:
        return 0


def _iso_day(value) -> str:
    if value is None:
        return ""
    if isinstance(value, date):
        return value.isoformat()
    return str(value).strip()[:10]


def _operator_card_payload(operator_id: str | None) -> dict | None:
    if not operator_id:
        return None
    row = operators_repo.get_active_operator_with_user(operator_id)
    if not row:
        row = pg_one(
            """SELECT o.*, u.telegram_id, u.username, u.photo_url, u.display_name AS user_display_name
               FROM operators o
               LEFT JOIN app_users u ON u.id = o.user_id
               WHERE o.id = %s
               LIMIT 1""",
            (operator_id,),
        )
    if not row:
        return None
    display_name = row.get("display_name") or row.get("user_display_name") or "Оператор"
    return {
        "id": row.get("id"),
        "operator_id": row.get("id"),
        "user_id": row.get("user_id"),
        "telegram_id": row.get("telegram_id"),
        "tg": row.get("telegram_id"),
        "username": row.get("username") or row.get("telegram_username") or "",
        "photo_url": row.get("photo_url") or "",
        "display_name": display_name,
        "name": display_name,
        "avatar_color": row.get("avatar_color") or "",
        "joined_at": row.get("joined_at"),
        "total_earned": _to_float(row, "total_earned"),
        "standard_earned": _to_float(row, "standard_earned"),
        "alt_earned": _to_float(row, "alt_earned"),
        "kpi_count": _to_int(row, "kpi_count"),
        "note": row.get("note") or "",
    }


def _shift_calendar_payload(operator_id: str | None) -> dict:
    now_d = datetime.now(timezone.utc).date()
    date_from = (now_d - timedelta(days=7)).isoformat()
    date_to = (now_d + timedelta(days=35)).isoformat()
    if not operator_id:
        return {
            "range": {"date_from": date_from, "date_to": date_to},
            "submissions": [],
            "assignments": [],
            "worked_dates": [],
        }
    submissions = shift_repo.list_shift_submissions(date_from, date_to, operator_id)
    assignments = shift_repo.list_shift_assignments(date_from, date_to, operator_id)
    worked_rows = shift_repo.list_worked_shift_dates(date_from, date_to, operator_id)
    return {
        "range": {"date_from": date_from, "date_to": date_to},
        "submissions": submissions,
        "assignments": assignments,
        "worked_dates": [
            {"operator_id": str(r.get("operator_id") or ""), "shift_date": str(r.get("shift_date") or "")}
            for r in worked_rows
        ],
    }


def _operator_income_analytics(operator_id: str | None, date_from: str | None = None, date_to: str | None = None) -> dict:
    if not operator_id:
        return {
            "period": {"from": date_from or "", "to": date_to or ""},
            "total": 0.0,
            "previous_total": 0.0,
            "change_percent": None,
            "daily": [],
            "by_model": [],
            "by_type": [],
            "kpi_counts": [],
            "entries_recent": [],
            "entries_today": [],
        }
    period_from, period_to = (date_from, date_to) if date_from and date_to else _month_bounds()
    where_sql, params = _approved_where(period_from, period_to, operator_id=operator_id)
    totals = income_repo.income_totals(where_sql, params) or {}
    total = _to_float(totals, "approved_amount")
    try:
        days = (datetime.strptime(period_to, "%Y-%m-%d").date() - datetime.strptime(period_from, "%Y-%m-%d").date()).days + 1
    except Exception:
        days = 1
    prev_to = datetime.strptime(period_from, "%Y-%m-%d").date() - timedelta(days=1)
    prev_from = prev_to - timedelta(days=max(days - 1, 0))
    prev_where, prev_params = _approved_where(prev_from.isoformat(), prev_to.isoformat(), operator_id=operator_id)
    prev_total = _to_float(income_repo.income_totals(prev_where, prev_params), "approved_amount")
    change = round((total / prev_total - 1) * 100) if prev_total > 0 else None
    entries_where, entries_params = _range_where(period_from, period_to, operator_id=operator_id)
    recent_rows = income_repo.list_income_summary_operator(entries_where, entries_params, limit=500)
    today = _today_iso()
    today_rows = [r for r in recent_rows if entry_business_day(r.get("occurred_at") or r.get("created_at")) == today]
    return {
        "period": {"from": period_from, "to": period_to},
        "total": total,
        "previous_total": prev_total,
        "change_percent": change,
        "approved_count": _to_int(totals, "approved_count"),
        "pending_amount": _to_float(totals, "pending_amount"),
        "pending_count": _to_int(totals, "pending_count"),
        "daily": [
            {
                "day": _iso_day(r.get("day")),
                "amount": _to_float(r, "amount"),
                "count": _to_int(r, "count"),
            }
            for r in (income_repo.income_daily_totals(where_sql, params) or [])
        ],
        "by_model": income_repo.income_totals_by_model(where_sql, params),
        "by_type": income_repo.income_totals_by_type(where_sql, params),
        "kpi_counts": income_repo.income_kpi_counts_by_subtype(where_sql, params),
        "entries_recent": recent_rows,
        "entries_today": today_rows,
    }


def _income_entries_payload(scope, *, limit: int = 120) -> tuple[list[dict], dict]:
    is_admin = bool(getattr(scope, "is_admin", False))
    operator_id = None if is_admin else getattr(scope, "operator_id", None)
    month_from, month_to = _month_bounds()
    where_sql, params = _range_where(month_from, month_to, operator_id=operator_id)
    if is_admin:
        rows = income_repo.list_income_summary_admin(where_sql, params, limit=limit)
    else:
        if not operator_id:
            return [], {}
        rows = income_repo.list_income_summary_operator(where_sql, params, limit=limit)

    today = _today_iso()
    today_where, today_params = _range_where(today, today, operator_id=operator_id)
    month_totals = income_repo.income_totals(where_sql, params) or {}
    today_totals = income_repo.income_totals(today_where, today_params) or {}
    return rows, {
        "month": {
            "from": month_from,
            "to": month_to,
            "approved_amount": _to_float(month_totals, "approved_amount"),
            "approved_count": _to_int(month_totals, "approved_count"),
            "pending_amount": _to_float(month_totals, "pending_amount"),
            "pending_count": _to_int(month_totals, "pending_count"),
        },
        "today": {
            "from": today,
            "to": today,
            "approved_amount": _to_float(today_totals, "approved_amount"),
            "approved_count": _to_int(today_totals, "approved_count"),
            "pending_amount": _to_float(today_totals, "pending_amount"),
            "pending_count": _to_int(today_totals, "pending_count"),
        },
    }


def operator_income_entries_today(operator_id: str | None, *, limit: int = 40) -> list[dict]:
    if not operator_id:
        return []
    today = _today_iso()
    where_sql, params = _range_where(today, today, operator_id=operator_id)
    return income_repo.list_income_summary_operator(where_sql, params, limit=limit)


def income_summary_payload(scope):
    limit = 120 if not getattr(scope, "is_admin", False) else 50
    rows, totals = _income_entries_payload(scope, limit=limit)
    if not getattr(scope, "is_admin", False) and not getattr(scope, "operator_id", None):
        return {"ok": False, "error": "not an operator"}, 403
    return {
        "ok": True,
        "entries": rows,
        "totals": totals,
        "meta": {"summary": True, "limit": limit},
    }, 200


def analytics_summary_payload(scope):
    if not getattr(scope, "is_admin", False):
        return {"ok": False, "error": "forbidden"}, 403
    month_from, month_to = _month_bounds()
    approved_where, approved_params = _approved_where(month_from, month_to)
    rows = income_repo.list_income_summary_admin(approved_where, approved_params, limit=1500)
    totals = income_repo.income_totals(approved_where, approved_params) or {}
    daily = income_repo.income_daily_totals(approved_where, approved_params)
    return {
        "ok": True,
        "period": {"kind": "month", "from": month_from, "to": month_to},
        "entries": rows,
        "totals": {
            "approved_amount": _to_float(totals, "approved_amount"),
            "approved_count": _to_int(totals, "approved_count"),
        },
        "daily": daily,
        "meta": {"summary": True, "limit": 1500},
    }, 200


def _compact_payroll_rows(rows: list[dict], id_key: str) -> list[dict]:
    keep = {
        id_key,
        "operator_name",
        "model_name",
        "telegram_id",
        "period_label",
        "period_from",
        "period_to",
        "revenue_amount",
        "base_amount",
        "total_amount",
        "operator_visible_amount",
        "display_amount",
        "period_standard_earned",
        "period_alt_earned",
        "period_kpi_count",
        "payout_percent",
        "pending_payouts_count",
        "pending_payouts_total",
        "previous_period_label",
        "previous_period_total",
        "previous_period_revenue",
        "previous_period_payouts_count",
        "previous_period_pending_count",
        "previous_period_pending_total",
        "goal_amount",
        "goal_reached",
        "is_current_period",
    }
    out = []
    for row in rows or []:
        out.append({k: row.get(k) for k in keep if k in row})
    return out


def payroll_summary_from_cached_payloads(scope, operator_payload: dict | None, model_payload: dict | None):
    is_admin = bool(getattr(scope, "is_admin", False))
    if is_admin:
        operators = _compact_payroll_rows((operator_payload or {}).get("operators") or [], "operator_id")
        try:  # owner, 2026-12-16: a teamlead-chatter's role pay is summed with his chatter pay
            from app.services.role_payroll_service import attach_role_pay

            operators = attach_role_pay(operators)
        except Exception:
            pass
        models = _compact_payroll_rows((model_payload or {}).get("models") or [], "model_id")
        return {
            "ok": True,
            "operators": operators,
            "models": models,
            "totals": {
                "operators_current": sum(float(x.get("base_amount") or x.get("total_amount") or 0) for x in operators),
                "models_current": sum(float(x.get("total_amount") or 0) for x in models),
                "operators_previous": sum(float(x.get("previous_period_total") or 0) for x in operators),
                "models_previous": sum(float(x.get("previous_period_total") or 0) for x in models),
            },
            "meta": {"summary": True},
        }, 200

    return {"ok": False, "error": "forbidden"}, 403


def operator_payroll_summary_payload(operator_id: str | None, ensure_payroll_schema_fn, materialize_operator_periods_fn):
    del materialize_operator_periods_fn
    if not operator_id:
        return {"ok": False, "error": "operator_not_configured"}, 403
    ensure_payroll_schema_fn()
    calc = operator_period_calc(operator_id, payroll_period_for())
    rows = payroll_repo.list_operator_payout_rows(operator_id, limit=10)
    last_payout = None
    for row in rows:
        payload = row.get("payload_json") or {}
        row["status"] = payload.get("status") or ("paid" if row.get("created_by_user_id") else "pending")
        row["period_label"] = payload.get("period_label") or ""
        if not last_payout and row["status"] == "paid":
            last_payout = row
    calc["last_payout"] = last_payout
    calc["operator_visible_amount"] = calc.get("base_amount") or calc.get("total_amount") or 0
    return {"ok": True, "payroll": calc, "payouts": rows}, 200


def profile_summary_payload(scope, user_id: str | None, admin_settings_fn, ensure_payroll_schema_fn, materialize_operator_periods_fn):
    is_admin = bool(getattr(scope, "is_admin", False))
    operator_id = getattr(scope, "operator_id", None)
    if is_admin:
        payload, status = admin_notifications_payload("new", admin_settings_fn(user_id), user_id)
        if status != 200:
            return payload, status
        rows, _totals = _income_entries_payload(scope, limit=20)
        return {
            "ok": True,
            "notifications": payload,
            "realtime": rows[:10],
            "meta": {"summary": True},
        }, 200

    if not operator_id:
        return {"ok": False, "error": "forbidden"}, 403
    notif_payload, notif_status = operator_notifications_payload(False, operator_id, "all")
    if notif_status != 200:
        return notif_payload, notif_status
    payroll_payload, payroll_status = operator_payroll_summary_payload(
        operator_id,
        ensure_payroll_schema_fn,
        materialize_operator_periods_fn,
    )
    shift_session = shift_repo.get_open_shift_session(operator_id)
    shift_calendar = _shift_calendar_payload(operator_id)
    return {
        "ok": True,
        "operator": _operator_card_payload(operator_id),
        "notifications": notif_payload,
        "payroll": payroll_payload if payroll_status == 200 else None,
        "payouts": (payroll_payload or {}).get("payouts") if payroll_status == 200 else [],
        "operator_stats": _operator_income_analytics(operator_id),
        "shift": {
            "session": shift_session,
            "pending_close": None,
            "calendar": shift_calendar,
            "submissions": shift_calendar.get("submissions") or [],
            "assignments": shift_calendar.get("assignments") or [],
            "worked_dates": shift_calendar.get("worked_dates") or [],
        },
        "meta": {"summary": True},
    }, 200
