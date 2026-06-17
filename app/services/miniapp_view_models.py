"""Server-side screen view models for miniapp pages."""

from __future__ import annotations

import time
from datetime import date, datetime, timedelta, timezone

from app.db.date_range import inclusive_date_range_bounds
from app.db.pg import pg_one
from app.repositories import income_repo, teams_repo
from app.services.access import primary_team_id
from app.services.goal_service import _build_agency_goal_progress, get_team_goal_progress_payload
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
from app.services.team_service import teams_overview_payload, _is_owner as _team_is_owner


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


def _operator_income_team_context(scope, operator_id: str | None) -> dict:
    if not operator_id:
        return {"primary_team": None, "members": [], "rank": None}
    visible = [str(x) for x in (getattr(scope, "visible_team_ids", ()) or ()) if x]
    team_id = visible[0] if visible else primary_team_id(operator_id)
    if not team_id:
        return {"primary_team": None, "members": [], "rank": None}
    team = teams_repo.get_team(team_id)
    if not team:
        return {"primary_team": None, "members": [], "rank": None}
    members = []
    for row in teams_repo.list_team_members([team_id]):
        members.append(
            {
                "operator_id": row.get("operator_id"),
                "telegram_id": row.get("telegram_id"),
                "tg": row.get("telegram_id"),
                "name": row.get("display_name") or "",
                "is_active": row.get("is_active", True),
            }
        )
    primary = {
        "id": team_id,
        "name": team.get("name") or "",
        "members": members,
    }
    return {"primary_team": primary, "members": members, "rank": None}


def _income_entries_today(rows: list[dict]) -> list[dict]:
    today = datetime.now(timezone.utc).date().isoformat()
    out = []
    for row in rows or []:
        day = str((row.get("occurred_at") or row.get("created_at") or ""))[:10]
        if day == today:
            out.append(row)
    return out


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
        shift_payload, shift_status = get_shift_session_payload(False, operator_id)
        requisites_payload, req_status = get_payment_requisites_tree_payload(
            is_admin=False,
            include_inactive_query=None,
            to_str_fn=to_str,
        )
        kpi_payload, kpi_status = get_kpi_subtypes_payload(
            include_inactive_query=None,
            to_str_fn=to_str,
        )
        entries = list(payload.get("entries") or [])
        payload["operator"] = _operator_card_payload(operator_id)
        payload["team"] = _operator_income_team_context(scope, operator_id)
        payload["shift"] = {
            "session": (shift_payload or {}).get("session") if shift_status == 200 else None,
            "pending_close": (shift_payload or {}).get("pending_close") if shift_status == 200 else None,
        }
        payload["requisites"] = requisites_payload if req_status == 200 else {
            "ok": False,
            "groups": [],
            "requisites": [],
            "tree": {"buckets": []},
        }
        payload["kpi_subtypes"] = kpi_payload.get("subtypes", []) if kpi_status == 200 else []
        payload["entries_recent"] = entries[:40]
        payload["entries_today"] = _income_entries_today(entries)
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
    people = {
        "operators": operators_payload.get("operators", []) if operators_status == 200 else [],
        "models": models_payload.get("models", []) if models_status == 200 else [],
    }
    payload = {
        "ok": True,
        "screen": "project",
        "people": people,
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


_MONTHS_RU = (
    "",
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь",
)


def _approved_income_where():
    return (
        "WHERE COALESCE(ie.occurred_at, ie.created_at) >= %s "
        "AND COALESCE(ie.occurred_at, ie.created_at) < %s AND ie.status='approved'"
    )


def _income_amount_between(date_from: str, date_to: str) -> float:
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    totals = income_repo.income_totals(_approved_income_where(), (start_ts, end_ts)) or {}
    return float(totals.get("approved_amount") or 0)


def _delta_percent(current: float, previous: float) -> int | None:
    if previous <= 0:
        return None
    return int(round((current - previous) / previous * 100))


def _operator_day_meta(row: dict) -> str:
    standard = float(row.get("standard_amount") or 0)
    alt = float(row.get("alt_amount") or 0)
    alt_label = str(row.get("alt_label") or "").strip()
    parts: list[str] = []
    if standard > 0:
        parts.append("OnlyFans")
    if alt > 0:
        parts.append(alt_label or "Crypto")
    return " · ".join(parts) if parts else "—"


def _dashboard_day_operators(day_str: str, compare_day_str: str | None = None) -> list[dict]:
    rows = income_repo.income_operator_daily_breakdown(day_str, day_str) or []
    prev_map: dict[str, float] = {}
    if compare_day_str:
        prev_rows = income_repo.income_operator_daily_breakdown(compare_day_str, compare_day_str) or []
        prev_map = {str(row.get("operator_id") or ""): float(row.get("amount") or 0) for row in prev_rows}
    max_amount = max([float(row.get("amount") or 0) for row in rows], default=0)
    items: list[dict] = []
    for row in rows:
        op_id = str(row.get("operator_id") or "")
        amount = round(float(row.get("amount") or 0))
        prev_amount = prev_map.get(op_id, 0)
        items.append(
            {
                "name": str(row.get("operator_name") or "Оператор"),
                "amount": amount,
                "meta": _operator_day_meta(row),
                "photo_url": str(row.get("photo_url") or "").strip(),
                "avatar_color": str(row.get("avatar_color") or "#6366f1"),
                "delta_pct": _delta_percent(amount, prev_amount) if compare_day_str else None,
                "bar_pct": int(round(amount / max_amount * 100)) if max_amount > 0 else 0,
            }
        )
    return items[:12]


def _period_label_ru(date_from: str, date_to: str) -> str:
    try:
        dt_from = datetime.strptime(str(date_from), "%Y-%m-%d").date()
        dt_to = datetime.strptime(str(date_to), "%Y-%m-%d").date()
    except Exception:
        return "Период"
    if dt_from.year == dt_to.year and dt_from.month == dt_to.month:
        return f"{_MONTHS_RU[dt_from.month]} {dt_from.year}"
    return f"{dt_from.strftime('%d.%m.%Y')} – {dt_to.strftime('%d.%m.%Y')}"


def _pace_operator_buckets(scope, agency_goal: dict) -> dict:
    teams_payload, status = teams_overview_payload(scope)
    if status != 200:
        return {"ahead": [], "on_track": [], "behind": []}
    days_total = max(1, int(agency_goal.get("days_total") or 1))
    days_elapsed = max(1, int(agency_goal.get("days_elapsed") or 1))
    ahead: list[dict] = []
    on_track: list[dict] = []
    behind: list[dict] = []
    seen: set[str] = set()
    for team in (teams_payload or {}).get("teams") or []:
        for member in team.get("members") or []:
            op_id = to_str(member.get("operator_id"))
            if not op_id or op_id in seen:
                continue
            seen.add(op_id)
            target = float(member.get("target_amount") or 0)
            metrics = member.get("metrics") or {}
            total = float(metrics.get("standard_amount") or 0) + float(metrics.get("alt_amount") or 0)
            if target <= 0:
                continue
            pct = int(round(total / target * 100))
            expected = target * (days_elapsed / days_total)
            pace_ratio = (total / expected) if expected > 0 else 0
            item = {
                "name": member.get("name") or "Оператор",
                "target": round(target, 2),
                "total": round(total, 2),
                "pct": pct,
            }
            if pace_ratio >= 1.0 or pct >= 100:
                ahead.append(item)
            elif pace_ratio >= 0.85:
                on_track.append(item)
            else:
                behind.append(item)
    ahead.sort(key=lambda x: x.get("pct") or 0, reverse=True)
    on_track.sort(key=lambda x: x.get("pct") or 0, reverse=True)
    behind.sort(key=lambda x: x.get("pct") or 0)
    return {"ahead": ahead[:8], "on_track": on_track[:8], "behind": behind[:8]}


def _dashboard_forecast(month_total: float, agency_goal: dict, *, margin_percent: float) -> dict:
    goal_amount = float(agency_goal.get("goal_amount") or agency_goal.get("display_goal_amount") or 0)
    days_total = max(1, int(agency_goal.get("days_total") or 1))
    days_elapsed = max(1, int(agency_goal.get("days_elapsed") or 1))
    days_left = max(0, int(agency_goal.get("days_left") or 0))
    avg = month_total / days_elapsed if days_elapsed > 0 else 0
    projected = round(avg * days_total)
    progress_pct = int(round(month_total / goal_amount * 100)) if goal_amount > 0 else 0
    gap = max(0, round(goal_amount - month_total)) if goal_amount > 0 else 0
    daily_needed = round(gap / days_left) if days_left > 0 and gap > 0 else 0
    margin = float(margin_percent or 0)
    net_profit_projected = round(projected * margin / 100) if projected > 0 else 0
    return {
        "projected": projected,
        "net_profit_projected": net_profit_projected,
        "progress_pct": progress_pct,
        "gap": gap,
        "days_left": days_left,
        "daily_needed": daily_needed,
    }


def _build_dashboard_payload(scope, *, operator_payload=None, model_payload=None) -> dict:
    agency_goal = _build_agency_goal_progress()
    month_from, month_to, month_kind = _period_bounds("month")
    goal_from = str(agency_goal.get("date_from") or month_from)
    goal_to = str(agency_goal.get("date_to") or month_to)
    month_analytics, month_status = _analytics_period_payload(
        scope,
        "month",
        operator_payload=operator_payload,
        model_payload=model_payload,
    )
    if month_status != 200:
        return month_analytics
    approved_amount = float((month_analytics.get("totals") or {}).get("approved_amount") or 0)
    finance = dict(month_analytics.get("finance") or {})
    margin_percent = float(finance.get("margin_percent") or 0)
    payroll_total = float(finance.get("payroll_total") or 0)
    expense_total = float(finance.get("expense_total") or 0)
    net_profit = float(finance.get("net_profit") or 0)

    today = datetime.now(timezone.utc).date()
    today_str = today.isoformat()
    yesterday_str = (today - timedelta(days=1)).isoformat()
    day_before_str = (today - timedelta(days=2)).isoformat()
    today_amount = _income_amount_between(today_str, today_str)
    yesterday_amount = _income_amount_between(yesterday_str, yesterday_str)
    day_before_amount = _income_amount_between(day_before_str, day_before_str)

    prev_from, prev_to, _ = _period_bounds("prevmonth")
    prev_amount = _income_amount_between(prev_from, prev_to)

    goal_amount = float(agency_goal.get("display_goal_amount") or agency_goal.get("goal_amount") or 0)
    done_amount = float(agency_goal.get("display_total") or agency_goal.get("total") or 0)
    month_total = float(agency_goal.get("month_total") or done_amount)
    expected_by_now = float(agency_goal.get("expected_by_now") or 0)
    progress_pct = int(agency_goal.get("pct") or 0)
    pace_pct = int(round(done_amount / expected_by_now * 100)) if expected_by_now > 0 else 0

    start_ts, end_ts = inclusive_date_range_bounds(month_from, month_to)
    channel_rows = income_repo.income_totals_by_payment_channel(
        _approved_income_where(),
        (start_ts, end_ts),
    )
    channel_total = sum(float(row.get("amount") or 0) for row in channel_rows) or approved_amount or 1
    channels = []
    for row in channel_rows:
        amount = round(float(row.get("amount") or 0))
        channels.append(
            {
                "key": str(row.get("channel_key") or ""),
                "label": str(row.get("label") or "—"),
                "amount": amount,
                "pct": int(round(amount / channel_total * 100)) if channel_total > 0 else 0,
            }
        )

    now = datetime.now(timezone.utc).isoformat()
    return {
        "ok": True,
        "screen": "dashboard",
        "period": {
            "label": _period_label_ru(month_from, month_to),
            "from": month_from,
            "to": month_to,
            "goal_from": goal_from,
            "goal_to": goal_to,
        },
        "radar": {
            "today": {
                "amount": round(today_amount),
                "delta_pct": _delta_percent(today_amount, yesterday_amount),
                "operators": _dashboard_day_operators(today_str, yesterday_str),
            },
            "yesterday": {
                "amount": round(yesterday_amount),
                "delta_pct": _delta_percent(yesterday_amount, day_before_amount),
                "operators": _dashboard_day_operators(yesterday_str, day_before_str),
            },
            "pace": {
                "progress_pct": progress_pct,
                "pace_pct": pace_pct,
                "goal_amount": round(goal_amount),
                "done_amount": round(done_amount),
                "operators": _pace_operator_buckets(scope, agency_goal),
            },
            "forecast": _dashboard_forecast(
                month_total if str(agency_goal.get("display_mode") or "") == "second_half" else approved_amount,
                agency_goal,
                margin_percent=margin_percent,
            ),
        },
        "snapshot": {
            "revenue": {
                "amount": round(approved_amount),
                "delta_pct": _delta_percent(approved_amount, prev_amount),
            },
            "net_profit": {
                "amount": round(net_profit),
                "margin_pct": int(margin_percent),
            },
            "expenses": {
                "total": round(payroll_total + expense_total),
                "payroll": round(payroll_total),
                "operating": round(expense_total),
            },
        },
        "waterfall": {
            "revenue": {
                "amount": round(approved_amount),
                "children": [
                    {"key": "payroll", "label": "Зарплаты", "amount": -round(payroll_total)},
                    {"key": "expenses", "label": "Расходы", "amount": -round(expense_total)},
                ],
            },
            "net_profit": {
                "amount": round(net_profit),
                "margin_pct": int(margin_percent),
                "channels": channels,
            },
        },
        "meta": {
            "view_model": True,
            "updated_at": now,
            "cache": "miss",
            "finance_ready": finance.get("net_profit") is not None and finance.get("payroll_total") is not None,
        },
    }


def dashboard_screen_payload(
    scope,
    *,
    operator_payload=None,
    model_payload=None,
    use_cache: bool = True,
):
    t0 = time.perf_counter()
    if not _team_is_owner(scope):
        return {"ok": False, "error": "forbidden"}, 403, {"dashboard": (time.perf_counter() - t0) * 1000}
    if not bool(getattr(scope, "is_admin", False)):
        return {"ok": False, "error": "forbidden"}, 403, {"dashboard": (time.perf_counter() - t0) * 1000}

    cache_key = make_scope_key(scope, "dashboard")
    if use_cache:
        cached = get_cached(cache_key)
        if cached:
            cached = dict(cached)
            cached.setdefault("meta", {})["cache"] = "hit"
            return cached, 200, {"cache": 0.0, "total": (time.perf_counter() - t0) * 1000}

    try:
        payload = _build_dashboard_payload(
            scope,
            operator_payload=operator_payload,
            model_payload=model_payload,
        )
    except Exception:
        return (
            {"ok": False, "error": "dashboard_build_failed"},
            500,
            {"dashboard": (time.perf_counter() - t0) * 1000},
        )
    if not payload.get("ok"):
        status = 403 if payload.get("error") == "forbidden" else 500
        return payload, status, {"dashboard": (time.perf_counter() - t0) * 1000}
    set_cached(cache_key, payload, ttl=30.0)
    return payload, 200, {"dashboard": (time.perf_counter() - t0) * 1000, "total": (time.perf_counter() - t0) * 1000}
