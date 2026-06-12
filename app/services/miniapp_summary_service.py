"""Compact first-render payloads for miniapp pages."""

from datetime import date, datetime, timezone

from app.db.date_range import inclusive_date_range_bounds
from app.repositories import income_repo, payroll_repo, shift_repo
from app.services.notification_service import admin_notifications_payload, operator_notifications_payload
from app.services.payroll_service import (
    operator_period_calc,
    payroll_period_for,
)


def _today_iso() -> str:
    return datetime.now(timezone.utc).date().isoformat()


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


def income_summary_payload(scope):
    rows, totals = _income_entries_payload(scope, limit=120)
    if not getattr(scope, "is_admin", False) and not getattr(scope, "operator_id", None):
        return {"ok": False, "error": "not an operator"}, 403
    return {
        "ok": True,
        "entries": rows,
        "totals": totals,
        "meta": {"summary": True, "limit": 120},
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
        payload, status = admin_notifications_payload("new", admin_settings_fn(user_id))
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
    return {
        "ok": True,
        "notifications": notif_payload,
        "payroll": payroll_payload if payroll_status == 200 else None,
        "shift": {"session": shift_session, "pending_close": None},
        "meta": {"summary": True},
    }, 200
