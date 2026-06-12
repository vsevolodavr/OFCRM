"""Server-side screen view models for miniapp pages."""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta, timezone

from app.db.date_range import inclusive_date_range_bounds
from app.db.pg import pg_one
from app.repositories import income_repo
from app.services.goal_service import get_team_goal_progress_payload
from app.services.miniapp_summary_service import (
    income_summary_payload,
    operator_payroll_summary_payload,
    payroll_summary_from_cached_payloads,
    profile_summary_payload,
)
from app.services.model_service import get_models_payload
from app.services.operator_service import get_operators_payload
from app.services.runtime_support_service import admin_settings_for_user, to_str
from app.services.screen_view_cache import get_cached, make_scope_key, set_cached
from app.services.team_service import teams_overview_payload


def _period_bounds(period: str) -> tuple[str, str, str]:
    today = datetime.now(timezone.utc).date()
    kind = str(period or "month").strip().lower() or "month"
    if kind == "today":
        d = today.isoformat()
        return d, d, kind
    if kind == "yesterday":
        d = (today - timedelta(days=1)).isoformat()
        return d, d, kind
    if kind == "week":
        start = today - timedelta(days=max(0, today.weekday()))
        return start.isoformat(), today.isoformat(), kind
    if kind == "prevmonth":
        first_this = date(today.year, today.month, 1)
        last_prev = first_this - timedelta(days=1)
        first_prev = date(last_prev.year, last_prev.month, 1)
        return first_prev.isoformat(), last_prev.isoformat(), kind
    first = date(today.year, today.month, 1)
    return first.isoformat(), today.isoformat(), "month"


def _analytics_finance_totals(scope, date_from: str, date_to: str, *, operator_payload=None, model_payload=None):
    payroll_total = 0.0
    if bool(getattr(scope, "is_admin", False)):
        summary, status = payroll_summary_from_cached_payloads(scope, operator_payload, model_payload)
        if status == 200 and isinstance(summary, dict):
            totals = summary.get("totals") or {}
            payroll_total = float(totals.get("operators_current") or 0) + float(totals.get("models_current") or 0)
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    expense_row = income_repo.expense_totals("WHERE occurred_at >= %s AND occurred_at < %s", (start_ts, end_ts)) or {}
    expense_total = float(expense_row.get("total_amount") or 0)
    ad_expense = float(expense_row.get("ad_amount") or 0)
    return {
        "payroll_total": payroll_total,
        "expense_total": expense_total,
        "ad_expense_total": ad_expense,
    }


def _analytics_period_payload(scope, period: str, *, operator_payload=None, model_payload=None):
    if not getattr(scope, "is_admin", False):
        return {"ok": False, "error": "forbidden"}, 403
    date_from, date_to, kind = _period_bounds(period)
    approved_where = (
        "WHERE COALESCE(ie.occurred_at, ie.created_at) >= %s "
        "AND COALESCE(ie.occurred_at, ie.created_at) < %s AND ie.status='approved'"
    )
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    params = (start_ts, end_ts)
    rows = income_repo.list_income_summary_admin(approved_where, params, limit=1500)
    totals = income_repo.income_totals(approved_where, params) or {}
    daily = income_repo.income_daily_totals(approved_where, params)
    approved_amount = float((totals or {}).get("approved_amount") or 0)
    approved_count = int((totals or {}).get("approved_count") or 0)
    days = max(1, (datetime.strptime(date_to, "%Y-%m-%d").date() - datetime.strptime(date_from, "%Y-%m-%d").date()).days + 1)
    finance = _analytics_finance_totals(
        scope,
        date_from,
        date_to,
        operator_payload=operator_payload,
        model_payload=model_payload,
    )
    net_profit = round(approved_amount - finance["payroll_total"] - finance["expense_total"])
    finance["net_profit"] = net_profit
    if approved_amount > 0:
        finance["margin_percent"] = round(net_profit / approved_amount * 100)
        finance["expense_ratio_percent"] = round(finance["expense_total"] / approved_amount * 100)
    else:
        finance["margin_percent"] = 0
        finance["expense_ratio_percent"] = 0
    return {
        "ok": True,
        "screen": "analytics",
        "period": {"kind": kind, "from": date_from, "to": date_to},
        "totals": {
            "approved_amount": approved_amount,
            "approved_count": approved_count,
            "avg_per_day": round(approved_amount / days),
        },
        "finance": finance,
        "daily": daily,
        "entries_count": len(rows or []),
        "meta": {"summary": True, "view_model": True},
    }, 200


def stats_screen_payload(scope, *, use_cache: bool = True):
    t0 = time.perf_counter()
    cache_key = make_scope_key(scope, "stats")
    if use_cache:
        cached = get_cached(cache_key)
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    teams_payload, teams_status = teams_overview_payload(scope)
    if teams_status != 200:
        return teams_payload, teams_status, {"teams": (time.perf_counter() - t0) * 1000}

    progress_payload, progress_status = get_team_goal_progress_payload(to_str_fn=to_str)
    team_progress = None
    team_goal = None
    if progress_status == 200 and isinstance(progress_payload, dict):
        team_progress = progress_payload.get("progress")
        team_goal = progress_payload.get("team_goal")

    now = datetime.now(timezone.utc).isoformat()
    payload = {
        "ok": True,
        "screen": "stats",
        "role": teams_payload.get("role") or "operator",
        "teams": teams_payload,
        "team_progress": team_progress,
        "team_goal": team_goal,
        "meta": {
            "view_model": True,
            "updated_at": now,
            "cache": "miss",
        },
    }
    set_cached(cache_key, payload, ttl=30.0)
    phases = {
        "teams": (time.perf_counter() - t0) * 1000,
        "total": (time.perf_counter() - t0) * 1000,
    }
    return payload, 200, phases


def salary_screen_payload(scope, *, operator_payload=None, model_payload=None, use_cache: bool = True):
    t0 = time.perf_counter()
    cache_key = make_scope_key(scope, "salary")
    if use_cache:
        cached = get_cached(cache_key)
        if cached:
            meta = (cached or {}).get("meta") or {}
            payroll_ready = bool(meta.get("payroll_ready"))
            if not payroll_ready and not cached.get("payroll"):
                cached = None
            else:
                cached = dict(cached)
                cached.setdefault("meta", {})["cache"] = "hit"
                return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    is_admin = bool(getattr(scope, "is_admin", False))
    if is_admin:
        payload, status = payroll_summary_from_cached_payloads(scope, operator_payload, model_payload)
        if status != 200:
            return payload, status, {"payroll": (time.perf_counter() - t0) * 1000}
        payload = dict(payload)
        payload["screen"] = "salary"
        meta = dict(payload.get("meta") or {})
        meta["view_model"] = True
        ops = payload.get("operators") or []
        mods = payload.get("models") or []
        meta["payroll_ready"] = bool(ops or mods or payload.get("payroll"))
        payload["meta"] = meta
        if meta["payroll_ready"]:
            set_cached(cache_key, payload, ttl=30.0)
        return payload, 200, {"payroll": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}

    from app.services.payroll_service import ensure_payroll_schema, materialize_operator_payroll_periods

    payload, status = operator_payroll_summary_payload(
        operator_id=getattr(scope, "operator_id", None),
        ensure_payroll_schema_fn=ensure_payroll_schema,
        materialize_operator_periods_fn=materialize_operator_payroll_periods,
    )
    if status != 200:
        return payload, status, {"payroll": (time.perf_counter() - t0) * 1000}
    payload = dict(payload)
    payload["screen"] = "salary"
    meta = dict(payload.get("meta") or {})
    meta["view_model"] = True
    meta["payroll_ready"] = bool(payload.get("payroll"))
    payload["meta"] = meta
    if meta["payroll_ready"]:
        set_cached(cache_key, payload, ttl=30.0)
    return payload, 200, {"payroll": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}


def analytics_screen_payload(
    scope,
    *,
    period: str = "month",
    operator_payload=None,
    model_payload=None,
    use_cache: bool = True,
):
    t0 = time.perf_counter()
    cache_key = make_scope_key(scope, "analytics", period=period)
    if use_cache:
        cached = get_cached(cache_key)
        if cached and bool(getattr(scope, "is_admin", False)):
            finance = (cached or {}).get("finance") or {}
            meta = (cached or {}).get("meta") or {}
            if (
                finance.get("net_profit") is None
                or finance.get("payroll_total") is None
                or meta.get("finance_ready") is not True
            ):
                cached = None
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    payload, status = _analytics_period_payload(
        scope,
        period,
        operator_payload=operator_payload,
        model_payload=model_payload,
    )
    if status != 200:
        return payload, status, {"analytics": (time.perf_counter() - t0) * 1000}
    set_cached(cache_key, payload, ttl=30.0)
    return payload, 200, {"analytics": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}


def income_screen_payload(scope, *, use_cache: bool = True):
    t0 = time.perf_counter()
    cache_key = make_scope_key(scope, "income")
    if use_cache:
        cached = get_cached(cache_key)
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    payload, status = income_summary_payload(scope)
    if status != 200:
        return payload, status, {"income": (time.perf_counter() - t0) * 1000}
    payload = dict(payload)
    payload["screen"] = "income"
    meta = dict(payload.get("meta") or {})
    meta["view_model"] = True
    payload["meta"] = meta
    set_cached(cache_key, payload, ttl=15.0)
    return payload, 200, {"income": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}


def profile_screen_payload(
    scope,
    *,
    user_id: str | None = None,
    ensure_payroll_schema_fn=None,
    materialize_operator_periods_fn=None,
    use_cache: bool = True,
):
    t0 = time.perf_counter()
    cache_key = make_scope_key(scope, "profile")
    if use_cache:
        cached = get_cached(cache_key)
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    from app.services.payroll_service import ensure_payroll_schema, materialize_operator_payroll_periods

    payload, status = profile_summary_payload(
        scope,
        user_id=user_id,
        admin_settings_fn=admin_settings_for_user,
        ensure_payroll_schema_fn=ensure_payroll_schema_fn or ensure_payroll_schema,
        materialize_operator_periods_fn=materialize_operator_periods_fn or materialize_operator_payroll_periods,
    )
    if status != 200:
        return payload, status, {"profile": (time.perf_counter() - t0) * 1000}
    payload = dict(payload)
    payload["screen"] = "profile"
    meta = dict(payload.get("meta") or {})
    meta["view_model"] = True
    payload["meta"] = meta
    set_cached(cache_key, payload, ttl=15.0)
    return payload, 200, {"profile": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}


def project_screen_payload(scope, *, use_cache: bool = True):
    t0 = time.perf_counter()
    cache_key = make_scope_key(scope, "project")
    if use_cache:
        cached = get_cached(cache_key)
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    if not bool(getattr(scope, "is_admin", False)):
        return {"ok": False, "error": "forbidden"}, 403, {"project": (time.perf_counter() - t0) * 1000}

    operators_payload, operators_status = get_operators_payload()
    models_payload, models_status = get_models_payload()
    pending_row = pg_one("SELECT COUNT(*) AS c FROM shift_submissions WHERE status='submitted'") or {}
    now = datetime.now(timezone.utc).isoformat()
    payload = {
        "ok": True,
        "screen": "project",
        "people": {
            "operators": operators_payload.get("operators", []) if operators_status == 200 else [],
            "models": models_payload.get("models", []) if models_status == 200 else [],
        },
        "shifts": {
            "pending_submissions": int(pending_row.get("c") or 0),
        },
        "meta": {
            "view_model": True,
            "updated_at": now,
            "cache": "miss",
        },
    }
    set_cached(cache_key, payload, ttl=30.0)
    return payload, 200, {"project": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}
