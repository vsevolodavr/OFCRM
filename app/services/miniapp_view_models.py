"""Server-side screen view models for miniapp pages."""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta, timezone

from app.db.date_range import inclusive_date_range_bounds
from app.db.pg import pg_one
from app.repositories import income_repo
from app.services.goal_service import get_team_goal_progress_payload
from app.services.miniapp_summary_service import (
    _operator_card_payload,
    _operator_income_analytics,
    _shift_calendar_payload,
    income_summary_payload,
    operator_payroll_summary_payload,
    payroll_summary_from_cached_payloads,
    profile_summary_payload,
)
from app.services.model_service import get_models_payload
from app.services.operator_service import get_operators_payload
from app.services.runtime_support_service import admin_settings_for_user, parse_iso_date, to_str
from app.services.screen_view_cache import get_cached, make_scope_key, set_cached
from app.services.kpi_subtype_service import get_kpi_subtypes_payload
from app.services.requisite_service import get_payment_requisites_tree_payload
from app.services.shift_service import get_shift_session_payload, list_shifts_payload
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


def _goal_date_str(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value.isoformat()
    s = str(value).strip()
    return s[:10] if s else None


def _operator_goal_period_bounds(
    teams_payload: dict | None,
    operator_id: str | None,
    agency_goal: dict | None,
    *,
    team_context: dict | None = None,
) -> tuple[str | None, str | None]:
    ctx = team_context if team_context is not None else _operator_team_context(teams_payload, operator_id)
    primary_goal = (ctx.get("primary_team") or {}).get("goal") or {}
    goal_from = _goal_date_str(primary_goal.get("date_from")) or _goal_date_str((agency_goal or {}).get("date_from"))
    goal_to = _goal_date_str(primary_goal.get("date_to")) or _goal_date_str((agency_goal or {}).get("date_to"))
    return goal_from, goal_to


def _operator_team_context(teams_payload: dict | None, operator_id: str | None) -> dict:
    teams = (teams_payload or {}).get("teams") or []
    if not operator_id:
        return {"primary_team": None, "members": [], "rank": None, "member_metrics": []}
    primary = None
    members = []
    for team in teams:
        team_members = team.get("members") or []
        if any(to_str(m.get("operator_id")) == to_str(operator_id) for m in team_members):
            primary = team
            members = team_members
            break
    metrics = sorted(
        members,
        key=lambda m: float(m.get("total") or m.get("fact") or m.get("earned") or 0),
        reverse=True,
    )
    rank = None
    for i, row in enumerate(metrics, start=1):
        if to_str(row.get("operator_id")) == to_str(operator_id):
            rank = i
            break
    return {
        "primary_team": primary,
        "members": members,
        "rank": rank,
        "member_metrics": metrics,
    }


def _operator_progress_payload(teams_payload: dict | None, operator_id: str | None) -> dict:
    context = _operator_team_context(teams_payload, operator_id)
    member = None
    for row in context.get("members") or []:
        if to_str(row.get("operator_id")) == to_str(operator_id):
            member = row
            break
    goal = (context.get("primary_team") or {}).get("goal") or {}
    metrics = (member or {}).get("metrics") or {}
    target = float((member or {}).get("target_amount") or (member or {}).get("goal") or 0)
    fact = float((member or {}).get("total") or (member or {}).get("fact") or 0)
    if fact <= 0:
        fact = float(metrics.get("standard_amount") or 0) + float(metrics.get("alt_amount") or 0)
    return {
        "operator_id": operator_id,
        "goal_id": goal.get("id") or goal.get("goal_id"),
        "target": target,
        "fact": fact,
        "percent": min(round(fact / target * 100), 100) if target > 0 else 0,
        "kpi_targets": (member or {}).get("kpi_targets") or (member or {}).get("kpi_targets_by_subtype") or {},
        "kpi_targets_by_subtype": (member or {}).get("kpi_targets_by_subtype") or (member or {}).get("kpi_targets") or {},
        "kpi_done": (member or {}).get("kpi_done") or (member or {}).get("kpi_done_by_subtype") or {},
        "kpi_done_by_subtype": (member or {}).get("kpi_done_by_subtype") or (member or {}).get("kpi_done") or {},
        "shift_days_total": int((member or {}).get("shift_days_total") or 0),
        "shift_days_left": int((member or {}).get("shift_days_left") or 0),
        "shift_days_worked": int((member or {}).get("shift_days_worked") or 0),
        "shift_days_missed": int((member or {}).get("shift_days_missed") or 0),
        "team": context.get("primary_team"),
    }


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
        if cached and not bool(getattr(scope, "is_admin", False)) and not cached.get("operator"):
            cached = None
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

    is_admin = bool(getattr(scope, "is_admin", False))
    operator_id = getattr(scope, "operator_id", None)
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
    if not is_admin:
        team_context = _operator_team_context(teams_payload, operator_id)
        goal_from, goal_to = _operator_goal_period_bounds(
            teams_payload, operator_id, team_goal, team_context=team_context
        )
        payload["operator"] = _operator_card_payload(operator_id)
        payload["operator_progress"] = _operator_progress_payload(teams_payload, operator_id)
        payload["income_analytics"] = _operator_income_analytics(operator_id, goal_from, goal_to)
        payload["team_context"] = team_context
        payload["agency_goal"] = team_goal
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
            if (
                finance.get("net_profit") is None
                or finance.get("payroll_total") is None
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
        if cached and not bool(getattr(scope, "is_admin", False)) and not cached.get("operator"):
            cached = None
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    payload, status = income_summary_payload(scope)
    if status != 200:
        return payload, status, {"income": (time.perf_counter() - t0) * 1000}
    payload = dict(payload)
    payload["screen"] = "income"
    if not bool(getattr(scope, "is_admin", False)):
        operator_id = getattr(scope, "operator_id", None)
        models_payload, models_status = get_models_payload()
        payload["people"] = {
            "models": models_payload.get("models", []) if models_status == 200 else [],
        }
        teams_payload, teams_status = teams_overview_payload(scope)
        shift_payload, shift_status = get_shift_session_payload(False, operator_id)
        shifts_payload, shifts_status = list_shifts_payload(
            is_admin=False,
            operator_id=operator_id,
            date_from="",
            date_to="",
            parse_iso_date_fn=parse_iso_date,
            to_str_fn=to_str,
        )
        requisites_payload, req_status = get_payment_requisites_tree_payload(
            is_admin=False,
            include_inactive_query=None,
            to_str_fn=to_str,
        )
        kpi_payload, kpi_status = get_kpi_subtypes_payload(
            include_inactive_query=None,
            to_str_fn=to_str,
        )
        analytics = _operator_income_analytics(operator_id)
        payload["operator"] = _operator_card_payload(operator_id)
        payload["team"] = _operator_team_context(teams_payload if teams_status == 200 else {}, operator_id)
        payload["shift"] = {
            "session": (shift_payload or {}).get("session") if shift_status == 200 else None,
            "pending_close": (shift_payload or {}).get("pending_close") if shift_status == 200 else None,
            "calendar": shifts_payload if shifts_status == 200 else _shift_calendar_payload(operator_id),
        }
        payload["requisites"] = requisites_payload if req_status == 200 else {
            "ok": False,
            "groups": [],
            "requisites": [],
            "tree": {"buckets": []},
        }
        payload["kpi_subtypes"] = kpi_payload.get("subtypes", []) if kpi_status == 200 else []
        payload["entries_recent"] = analytics.get("entries_recent") or payload.get("entries") or []
        payload["entries_today"] = analytics.get("entries_today") or []
        payload["income_analytics"] = analytics
        now_d = datetime.now(timezone.utc).date()
        payload["late_income_bounds"] = {
            "min_date": (now_d - timedelta(days=7)).isoformat(),
            "max_date": now_d.isoformat(),
            "now": datetime.now(timezone.utc).isoformat(),
        }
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
        if cached and not bool(getattr(scope, "is_admin", False)) and not cached.get("operator"):
            cached = None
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
    if not bool(getattr(scope, "is_admin", False)):
        operator_id = getattr(scope, "operator_id", None)
        teams_payload, teams_status = teams_overview_payload(scope)
        payload.setdefault("operator", _operator_card_payload(operator_id))
        payload["team_context"] = _operator_team_context(teams_payload if teams_status == 200 else {}, operator_id)
        payload.setdefault("operator_stats", _operator_income_analytics(operator_id))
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
