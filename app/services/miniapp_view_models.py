"""Server-side screen view models for miniapp pages."""

from __future__ import annotations

import logging
import time
from datetime import date, datetime, timedelta, timezone

from app.db.date_range import business_today_iso, entry_business_day, inclusive_date_range_bounds
from app.db.pg import pg_one
from app.repositories import income_repo, teams_repo
from app.services.access import primary_team_id
from app.services.goal_service import _build_agency_goal_progress, get_team_goal_progress_payload
from app.services.miniapp_summary_service import (
    _operator_card_payload,
    _operator_income_analytics,
    _shift_calendar_payload,
    income_summary_payload,
    operator_income_entries_today,
    operator_payroll_summary_payload,
    payroll_summary_from_cached_payloads,
    profile_summary_payload,
)
from app.services.model_service import get_models_payload
from app.services.operator_service import get_operators_payload
from app.services.runtime_support_service import admin_settings_for_user, parse_iso_date, to_str
from app.services.screen_view_cache import get_cached, make_scope_key, set_cached
from app.services.kpi_subtype_service import get_kpi_subtypes_payload
from app.services.payroll_service import (
    late_income_month_bounds,
    model_period_calc,
    operator_period_calc,
)
from app.services.requisite_service import get_payment_requisites_tree_payload
from app.services.shift_service import get_shift_session_payload, list_shifts_payload
from app.services.team_service import teams_overview_payload, _is_owner as _team_is_owner


def _current_dashboard_period_kind(today: date | None = None) -> str:
    current = today or date.fromisoformat(business_today_iso())
    return "first_half" if current.day <= 15 else "second_half"


def _period_bounds(period: str | None, *, period_month: str | None = None,
                   custom_from: str | None = None, custom_to: str | None = None) -> tuple[str, str, str]:
    today = date.fromisoformat(business_today_iso())
    kind = str(period or _current_dashboard_period_kind(today)).strip().lower()
    if kind == "custom" and custom_from and custom_to:
        try:
            start = datetime.strptime(custom_from[:10], "%Y-%m-%d").date()
            end = datetime.strptime(custom_to[:10], "%Y-%m-%d").date()
            if start <= end:
                return start.isoformat(), end.isoformat(), kind
        except ValueError:
            pass
    if kind in ("first_half", "second_half", "month"):
        try:
            month = datetime.strptime((period_month or today.strftime("%Y-%m"))[:7], "%Y-%m").date()
        except ValueError:
            month = today
        first = date(month.year, month.month, 1)
        next_month = date(month.year + (month.month == 12), 1 if month.month == 12 else month.month + 1, 1)
        last = next_month - timedelta(days=1)
        if kind == "first_half":
            return first.isoformat(), date(month.year, month.month, 15).isoformat(), kind
        if kind == "second_half":
            return date(month.year, month.month, 16).isoformat(), last.isoformat(), kind
        return first.isoformat(), last.isoformat(), kind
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


def _elapsed_days(date_from: str, date_to: str, today: date | None = None) -> int:
    """Days of the period that have already started (today included): an average per day of a
    running month must not be divided by the days that are still ahead."""
    current = today or date.fromisoformat(business_today_iso())
    first = date.fromisoformat(str(date_from)[:10])
    last = min(date.fromisoformat(str(date_to)[:10]), current)
    return max(1, (last - first).days + 1)


def _income_entries_today(rows: list[dict]) -> list[dict]:
    today = business_today_iso()
    out = []
    for row in rows or []:
        day = entry_business_day(row.get("occurred_at") or row.get("created_at"))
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


def _dashboard_expense_breakdown(date_from: str, date_to: str) -> dict:
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    rows = income_repo.list_expenses(
        "WHERE COALESCE(occurred_at, created_at) >= %s AND COALESCE(occurred_at, created_at) < %s",
        (start_ts, end_ts),
    ) or []
    models_groups: dict[str, dict] = {}
    other_groups: dict[str, dict] = {}
    models_total = 0.0
    other_total = 0.0

    def _item(row: dict) -> dict:
        occurred = row.get("occurred_at")
        occurred_at = occurred.isoformat() if hasattr(occurred, "isoformat") else str(occurred or "")
        return {
            "id": str(row.get("id") or ""),
            "amount": round(float(row.get("amount") or 0), 2),
            "type": str(row.get("expense_type") or "Прочее").strip() or "Прочее",
            "model": str(row.get("model_name") or "").strip(),
            "comment": str(row.get("comment") or "").strip(),
            "social": str(row.get("social_source") or "").strip(),
            "occurred_at": occurred_at[:10] if occurred_at else "",
        }

    for row in rows:
        amount = float(row.get("amount") or 0)
        if amount <= 0:
            continue
        item = _item(row)
        model_name = item["model"]
        if model_name:
            bucket = models_groups.setdefault(
                model_name,
                {"key": model_name, "label": model_name, "total": 0.0, "items": []},
            )
            bucket["total"] = round(bucket["total"] + amount, 2)
            bucket["items"].append(item)
            models_total = round(models_total + amount, 2)
            continue
        expense_type = item["type"]
        bucket = other_groups.setdefault(
            expense_type,
            {"key": expense_type, "label": expense_type, "total": 0.0, "items": []},
        )
        bucket["total"] = round(bucket["total"] + amount, 2)
        bucket["items"].append(item)
        other_total = round(other_total + amount, 2)

    def _sorted_groups(groups: dict[str, dict]) -> list[dict]:
        return sorted(groups.values(), key=lambda row: (-float(row.get("total") or 0), str(row.get("label") or "")))

    for group in list(models_groups.values()) + list(other_groups.values()):
        group["items"].sort(
            key=lambda row: (
                str(row.get("occurred_at") or ""),
                -float(row.get("amount") or 0),
            ),
            reverse=True,
        )

    return {
        "models": {"total": models_total, "groups": _sorted_groups(models_groups)},
        "other": {"total": other_total, "groups": _sorted_groups(other_groups)},
        "operating_total": round(models_total + other_total, 2),
    }


def _analytics_finance_totals(scope, date_from: str, date_to: str, *, operator_payload=None, model_payload=None):
    payroll_total = 0.0
    if bool(getattr(scope, "is_admin", False)):
        period_from, period_to = inclusive_date_range_bounds(date_from, date_to)
        payroll_period = {"from": period_from, "to": period_to}
        operators = (operator_payload or {}).get("operators") or []
        models = (model_payload or {}).get("models") or []
        for operator in operators:
            operator_id = str(operator.get("operator_id") or "").strip()
            if operator_id:
                payroll_total += float(
                    operator_period_calc(operator_id, payroll_period, op=operator).get("base_amount") or 0
                )
        for model in models:
            model_id = str(model.get("model_id") or "").strip()
            if model_id:
                payroll_total += float(
                    model_period_calc(model_id, payroll_period, model=model).get("total_amount") or 0
                )
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    expense_row = income_repo.expense_totals(
        "WHERE COALESCE(occurred_at, created_at) >= %s AND COALESCE(occurred_at, created_at) < %s",
        (start_ts, end_ts),
    ) or {}
    expense_total = float(expense_row.get("total_amount") or 0)
    ad_expense = float(expense_row.get("ad_amount") or 0)
    out = {
        "payroll_total": payroll_total,
        "expense_total": expense_total,
        "ad_expense_total": ad_expense,
    }
    if bool(getattr(scope, "is_admin", False)):
        # Spec item 4: commission kept from payouts paid in the period (frozen in each payout).
        try:
            row = pg_one(
                """SELECT COALESCE(SUM((payload_json->>'commission_amount')::numeric), 0) AS total
                   FROM miniapp_operator_payouts
                   WHERE payload_json->>'status' = 'paid'
                     AND COALESCE(payload_json->>'commission_amount', '') <> ''
                     AND (payload_json->>'paid_at')::timestamptz >= %s
                     AND (payload_json->>'paid_at')::timestamptz < %s""",
                (start_ts, end_ts),
            ) or {}
            out["commission_total"] = float(row.get("total") or 0)
        except Exception:
            out["commission_total"] = 0.0
    return out


def _analytics_period_payload(scope, period: str, *, operator_payload=None, model_payload=None,
                              date_from: str | None = None, date_to: str | None = None,
                              lite: bool = False):
    if not getattr(scope, "is_admin", False):
        return {"ok": False, "error": "forbidden"}, 403
    if date_from and date_to:
        kind = period
    else:
        date_from, date_to, kind = _period_bounds(period)
    approved_where = (
        "WHERE COALESCE(ie.occurred_at, ie.created_at) >= %s "
        "AND COALESCE(ie.occurred_at, ie.created_at) < %s AND ie.status='approved'"
    )
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    params = (start_ts, end_ts)
    totals = income_repo.income_totals(approved_where, params) or {}
    approved_amount = float((totals or {}).get("approved_amount") or 0)
    approved_count = int((totals or {}).get("approved_count") or 0)
    days = _elapsed_days(date_from, date_to)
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
    model_rows = income_repo.income_totals_by_model(approved_where, params) or []
    operator_rows = income_repo.income_operator_daily_breakdown(date_from, date_to) or []
    model_items = [
            {
                "name": str(row.get("model_name") or "Модель"),
                "amount": float(row.get("amount") or 0),
                "is_active": bool(row.get("model_is_active", True)),
                "deleted": not bool(row.get("model_is_active", True)),
            }
            for row in model_rows
        ]
    operator_items = [
            {
                "name": str(row.get("operator_name") or "Оператор"),
                "amount": float(row.get("amount") or 0),
                "is_active": bool(row.get("operator_is_active", True)),
                "deleted": not bool(row.get("operator_is_active", True)),
                "photo_url": str(row.get("photo_url") or "").strip(),
                "avatar_color": str(row.get("avatar_color") or "").strip(),
                "meta": str(row.get("alt_label") or "-"),
            }
            for row in operator_rows
        ]
    operator_items.sort(key=lambda row: float(row.get("amount") or 0), reverse=True)
    top_bottom = {
        "models": model_items,
        "operators": operator_items,
        "operator_top": operator_items[:3],
        "operator_bottom": list(reversed(operator_items[-3:])),
    }
    payload = {
        "ok": True,
        "screen": "analytics",
        "period": {"kind": kind, "from": date_from, "to": date_to},
        "totals": {
            "approved_amount": approved_amount,
            "approved_count": approved_count,
            "avg_per_day": round(approved_amount / days),
        },
        "finance": finance,
        "daily": [] if lite else (income_repo.income_daily_totals(approved_where, params) or []),
        "top_bottom": top_bottom,
        "entries_count": 0 if lite else approved_count,
        "meta": {"summary": True, "view_model": True, "lite": lite},
    }
    return payload, 200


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
        month_payload, month_status = _analytics_period_payload(
            scope,
            "month",
            operator_payload=operator_payload,
            model_payload=model_payload,
            lite=True,
        )
        if month_status == 200:
            month_finance = month_payload.get("finance") or {}
            payload["finance_summary"] = {
                "monthly_income": float((month_payload.get("totals") or {}).get("approved_amount") or 0),
                "payroll_total": float(month_finance.get("payroll_total") or 0),
                "expense_total": float(month_finance.get("expense_total") or 0),
                "commission_total": float(month_finance.get("commission_total") or 0),
                "period": month_payload.get("period") or {},
            }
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
    date_from: str | None = None,
    date_to: str | None = None,
    operator_payload=None,
    model_payload=None,
    use_cache: bool = True,
):
    t0 = time.perf_counter()
    cache_period = f"{period}:{date_from or ''}:{date_to or ''}"
    cache_key = make_scope_key(scope, "analytics", period=cache_period)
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
        date_from=date_from,
        date_to=date_to,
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
    operator_id = getattr(scope, "operator_id", None)
    is_admin = bool(getattr(scope, "is_admin", False))
    if operator_id:
        if is_admin:
            analytics = _operator_income_analytics(operator_id)
            entries = list(analytics.get("entries_recent") or [])
            entries_today = list(analytics.get("entries_today") or [])
            payload["entries"] = entries
            payload["income_analytics"] = analytics
        else:
            entries = list(payload.get("entries") or [])
            entries_today = operator_income_entries_today(operator_id)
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
        payload["operator"] = _operator_card_payload(operator_id)
        payload["team"] = _operator_income_team_context(scope, operator_id)
        try:
            from app.services.payout_extras_service import split_any_team_enabled

            if split_any_team_enabled():
                # Spec item 11: split a payment with anyone in the agency (grouped by team, own team first).
                from app.services.income_split_service import list_agency_split_candidates

                payload["split_candidates"] = list_agency_split_candidates(operator_id)
        except Exception:
            pass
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
        payload["entries_today"] = entries_today
        late_bounds = late_income_month_bounds()
        payload["late_income_bounds"] = {
            "min_date": late_bounds.get("min_date") or "",
            "max_date": late_bounds.get("max_date") or "",
            "max_time": late_bounds.get("max_time") or "",
            "month_label": late_bounds.get("month_label") or "",
            "timezone": late_bounds.get("timezone") or "",
            "now": late_bounds.get("now") or "",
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
    return " · ".join(parts) if parts else "-"


def _dashboard_day_operators(
    date_from: str,
    date_to: str,
    compare_from: str | None = None,
    compare_to: str | None = None,
) -> list[dict]:
    rows = income_repo.income_operator_daily_breakdown(date_from, date_to) or []
    prev_map: dict[str, float] = {}
    if compare_from and compare_to:
        prev_rows = income_repo.income_operator_daily_breakdown(compare_from, compare_to) or []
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
                "delta_pct": _delta_percent(amount, prev_amount) if compare_from else None,
                "bar_pct": int(round(amount / max_amount * 100)) if max_amount > 0 else 0,
            }
        )
    return items[:12]


def _short_period_label(kind: str, date_from: str, date_to: str) -> str:
    try:
        start = datetime.strptime(str(date_from)[:10], "%Y-%m-%d").date()
        end = datetime.strptime(str(date_to)[:10], "%Y-%m-%d").date()
    except Exception:
        return "Период"
    mon = _MONTHS_RU[start.month]
    if kind == "today":
        return "Сегодня"
    if kind == "first_half":
        return f"1–15 {mon}"
    if kind == "second_half":
        return f"16–{end.day} {mon}"
    if kind == "month":
        return f"{mon}"
    if start == end:
        return f"{start.day:02d}.{start.month:02d}"
    return f"{start.day:02d}.{start.month:02d}–{end.day:02d}.{end.month:02d}"


def _previous_dashboard_period(kind: str, period_from: str, period_to: str) -> tuple[str, str]:
    start = datetime.strptime(period_from, "%Y-%m-%d").date()
    end = datetime.strptime(period_to, "%Y-%m-%d").date()
    if kind == "today":
        prev = start - timedelta(days=1)
        return prev.isoformat(), prev.isoformat()
    if kind in ("first_half", "second_half", "month"):
        prev_month_last = date(start.year, start.month, 1) - timedelta(days=1)
        prev_first = date(prev_month_last.year, prev_month_last.month, 1)
        prev_last = prev_month_last
        if kind == "first_half":
            return prev_first.isoformat(), date(prev_first.year, prev_first.month, 15).isoformat()
        if kind == "second_half":
            return date(prev_first.year, prev_first.month, 16).isoformat(), prev_last.isoformat()
        return prev_first.isoformat(), prev_last.isoformat()
    span = max(1, (end - start).days + 1)
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=span - 1)
    return prev_start.isoformat(), prev_end.isoformat()


def _radar_previous_period(kind: str, period_from: str, period_to: str) -> tuple[str, str]:
    """Return the immediately preceding comparable window for the radar."""
    start = datetime.strptime(period_from, "%Y-%m-%d").date()
    end = datetime.strptime(period_to, "%Y-%m-%d").date()
    if kind == "today":
        previous = start - timedelta(days=1)
        return previous.isoformat(), previous.isoformat()
    if kind == "first_half":
        previous_month_last = date(start.year, start.month, 1) - timedelta(days=1)
        return date(previous_month_last.year, previous_month_last.month, 16).isoformat(), previous_month_last.isoformat()
    if kind == "second_half":
        return start.replace(day=1).isoformat(), date(start.year, start.month, 15).isoformat()
    if kind == "month":
        previous_month_last = date(start.year, start.month, 1) - timedelta(days=1)
        previous_month_first = date(previous_month_last.year, previous_month_last.month, 1)
        return previous_month_first.isoformat(), previous_month_last.isoformat()
    span = max(1, (end - start).days + 1)
    previous_end = start - timedelta(days=1)
    return (previous_end - timedelta(days=span - 1)).isoformat(), previous_end.isoformat()


def _align_end_to_elapsed(prev_from: str, prev_to: str, current_from: str, current_data_to: str) -> str:
    """Clip previous window to the same number of elapsed days as the current one."""
    current_start = datetime.strptime(current_from[:10], "%Y-%m-%d").date()
    current_end = datetime.strptime(current_data_to[:10], "%Y-%m-%d").date()
    prev_start = datetime.strptime(prev_from[:10], "%Y-%m-%d").date()
    prev_end = datetime.strptime(prev_to[:10], "%Y-%m-%d").date()
    elapsed_days = max(1, (current_end - current_start).days + 1)
    aligned = prev_start + timedelta(days=elapsed_days - 1)
    if aligned > prev_end:
        aligned = prev_end
    if aligned < prev_start:
        aligned = prev_start
    return aligned.isoformat()


def _elapsed_aligned_previous_period(
    kind: str,
    period_from: str,
    period_to: str,
    data_to: str,
) -> tuple[str, str, str]:
    """Same kind of period last cycle, clipped to elapsed days of the current window."""
    prev_from, prev_to = _previous_dashboard_period(kind, period_from, period_to)
    aligned_to = _align_end_to_elapsed(prev_from, prev_to, period_from, data_to)
    return prev_from, aligned_to, prev_to


def _period_label_ru(date_from: str, date_to: str) -> str:
    try:
        dt_from = datetime.strptime(str(date_from), "%Y-%m-%d").date()
        dt_to = datetime.strptime(str(date_to), "%Y-%m-%d").date()
    except Exception:
        return "Период"
    if dt_from.year == dt_to.year and dt_from.month == dt_to.month:
        return f"{_MONTHS_RU[dt_from.month]} {dt_from.year}"
    return f"{dt_from.strftime('%d.%m.%Y')} – {dt_to.strftime('%d.%m.%Y')}"


def _health_plan_score(percent: float | int | None) -> dict:
    value = float(percent or 0)
    if value >= 100:
        return {"score": 100, "status": "good", "tone": "green"}
    if value >= 90:
        return {"score": 90, "status": "good", "tone": "green"}
    if value >= 80:
        return {"score": 75, "status": "attention", "tone": "gold"}
    if value >= 70:
        return {"score": 55, "status": "attention", "tone": "gold"}
    return {"score": 35, "status": "risk", "tone": "red"}


def _health_model_score(delta_percent: float | int | None) -> dict:
    delta = float(delta_percent or 0)
    if delta >= 0:
        return {"score": 100, "status": "good", "tone": "green"}
    if delta >= -10:
        return {"score": 75, "status": "attention", "tone": "gold"}
    return {"score": 45, "status": "risk", "tone": "red"}


def _dashboard_team_health(scope, agency_goal: dict) -> dict:
    teams_payload, status = teams_overview_payload(scope)
    if status != 200:
        return {"teams": [], "operators": []}
    days_total = max(1, int(agency_goal.get("days_total") or 1))
    days_elapsed = max(1, int(agency_goal.get("days_elapsed") or 1))
    teams: list[dict] = []
    operators: list[dict] = []
    ahead: list[dict] = []
    on_track: list[dict] = []
    behind: list[dict] = []
    seen: set[str] = set()
    for team in (teams_payload or {}).get("teams") or []:
        team_goal = team.get("goal") or {}
        team_metrics = team.get("metrics") or {}
        team_target = float(team_goal.get("goal_amount") or 0)
        team_total = float(team_metrics.get("total_amount") or 0)
        team_pct = float(team_metrics.get("goal_percent") or (
            team_total / team_target * 100 if team_target > 0 else 0
        ))
        team_score = _health_plan_score(team_pct)
        teams.append({
            "team_id": str(team.get("id") or ""),
            "name": team.get("name") or "Команда",
            "target": round(team_target, 2),
            "total": round(team_total, 2),
            "pct": round(team_pct, 1),
            **team_score,
        })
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
                "photo_url": str(member.get("photo_url") or "").strip(),
                "avatar_color": str(member.get("avatar_color") or "").strip(),
                "operator_id": op_id,
                "telegram_id": member.get("telegram_id"),
                "target": round(target, 2),
                "total": round(total, 2),
                "pct": pct,
                "overrun_amount": round(max(0.0, total - target), 2),
                "overrun_percent": round(max(0.0, total - target) / target * 100, 1),
                "pace_percent": round(pace_ratio * 100, 1),
            }
            item.update(_health_plan_score(pct))
            operators.append({
                **item,
                "team_id": str(team.get("id") or ""),
                "team_name": team.get("name") or "Команда",
            })
            if pace_ratio >= 1.0 or pct >= 100:
                ahead.append(item)
            elif pace_ratio >= 0.85:
                on_track.append(item)
            else:
                behind.append(item)
    ahead.sort(key=lambda x: x.get("pct") or 0, reverse=True)
    on_track.sort(key=lambda x: x.get("pct") or 0, reverse=True)
    behind.sort(key=lambda x: x.get("pct") or 0, reverse=True)
    return {
        "teams": teams,
        "operators": operators,
        "buckets": {"ahead": ahead[:8], "on_track": on_track[:8], "behind": behind[:8]},
    }


def _pace_operator_buckets(scope, agency_goal: dict) -> dict:
    return _dashboard_team_health(scope, agency_goal).get(
        "buckets", {"ahead": [], "on_track": [], "behind": []}
    )


def _dashboard_agency_health(
    *,
    approved_amount: float,
    goal_amount: float,
    margin_percent: float,
    team_health: dict,
    current_model_rows: list[dict],
    previous_model_rows: list[dict],
) -> dict:
    revenue_percent = (approved_amount / goal_amount * 100) if goal_amount > 0 else 0
    revenue = {"percent": round(revenue_percent, 1), **_health_plan_score(revenue_percent)}

    teams = list(team_health.get("teams") or [])
    operators = list(team_health.get("operators") or [])
    team_scores = [float(item.get("score") or 0) for item in teams]
    operator_scores = [float(item.get("score") or 0) for item in operators]
    team_score = round(sum(team_scores) / len(team_scores)) if team_scores else 0
    operator_score = round(sum(operator_scores) / len(operator_scores)) if operator_scores else 0
    combined_team_score = round((team_score + operator_score) / 2) if teams and operators else (team_score or operator_score)
    team_status = _health_plan_score(combined_team_score)
    attention_operators = [
        item for item in operators if item.get("status") != "good"
    ]
    team = {
        "score": combined_team_score,
        "status": team_status["status"],
        "tone": team_status["tone"],
        "team_count": len(teams),
        "operator_count": len(operators),
        "attention_count": len(attention_operators),
        "teams": sorted(teams, key=lambda item: item.get("pct") or 0),
        "operators": sorted(attention_operators, key=lambda item: item.get("pct") or 0),
    }

    previous_by_name = {
        str(row.get("model_name") or "Модель"): float(row.get("amount") or 0)
        for row in previous_model_rows
    }
    models = []
    for row in current_model_rows:
        if not bool(row.get("model_is_active", True)):
            continue
        name = str(row.get("model_name") or "Модель")
        amount = float(row.get("amount") or 0)
        previous = previous_by_name.get(name, 0)
        delta = _delta_percent(amount, previous)
        status = _health_model_score(delta)
        models.append({
            "model_id": str(row.get("model_id") or ""),
            "name": name,
            "amount": round(amount, 2),
            "previous_amount": round(previous, 2),
            "delta_percent": delta,
            **status,
        })
    models.sort(key=lambda item: item.get("delta_percent") if item.get("delta_percent") is not None else -1000)
    model_score = round(sum(float(item.get("score") or 0) for item in models) / len(models)) if models else 0
    model_status = _health_model_score(0 if model_score >= 90 else -10 if model_score >= 70 else -11)
    models_health = {
        "score": model_score,
        "status": model_status["status"],
        "tone": model_status["tone"],
        "model_count": len(models),
        "attention_count": sum(1 for item in models if item.get("status") != "good"),
        "items": models,
    }

    margin_status = (
        "good" if margin_percent >= 35
        else "attention" if margin_percent >= 25
        else "risk"
    )
    score_parts = [revenue["score"], team["score"], models_health["score"]]
    score = round(sum(score_parts) / len(score_parts)) if score_parts else 0
    overall_status = "good" if score >= 90 else "attention" if score >= 70 else "risk"
    attention_count = sum(
        item["status"] != "good"
        for item in (revenue, team, models_health)
    )
    return {
        "score": score,
        "status": overall_status,
        "attention_count": attention_count,
        "revenue": revenue,
        "margin": {
            "percent": round(margin_percent, 1),
            "status": margin_status,
            "tone": "green" if margin_status == "good" else "gold" if margin_status == "attention" else "red",
            "included_in_score": False,
        },
        "team": team,
        "models": models_health,
    }


def _dashboard_forecast(
    period_total: float,
    agency_goal: dict,
    *,
    margin_percent: float,
    period_from: str,
    period_to: str,
    data_to: str,
) -> dict:
    goal_amount = float(agency_goal.get("goal_amount") or agency_goal.get("display_goal_amount") or 0)
    start = datetime.strptime(period_from, "%Y-%m-%d").date()
    end = datetime.strptime(period_to, "%Y-%m-%d").date()
    elapsed_end = datetime.strptime(data_to, "%Y-%m-%d").date()
    days_total = max(1, (end - start).days + 1)
    days_elapsed = max(1, (elapsed_end - start).days + 1)
    days_left = max(0, (end - elapsed_end).days)
    avg = period_total / days_elapsed if days_elapsed > 0 else 0
    projected = round(avg * days_total)
    progress_pct = int(round(period_total / goal_amount * 100)) if goal_amount > 0 else 0
    gap = max(0, round(goal_amount - period_total)) if goal_amount > 0 else 0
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
        "actual": round(period_total),
        "goal": round(goal_amount),
    }


def _build_dashboard_payload(scope, *, operator_payload=None, model_payload=None,
                             period: str | None = None, period_month: str | None = None,
                             custom_from: str | None = None, custom_to: str | None = None) -> dict:
    period_from, period_to, period_kind = _period_bounds(
        period, period_month=period_month, custom_from=custom_from, custom_to=custom_to
    )
    goal_period = "total" if period_kind == "month" else (
        period_kind if period_kind in {"first_half", "second_half"} else None
    )
    agency_goal = _build_agency_goal_progress(selected_period=goal_period)
    today_iso = business_today_iso()
    data_to = min(period_to, today_iso)
    if data_to < period_from:
        data_to = period_from
    goal_from = str(agency_goal.get("date_from") or period_from)
    goal_to = str(agency_goal.get("date_to") or period_to)
    # Dashboard data is calculated for the selected period. Keep the displayed
    # range intact, but never include future dates in actuals.
    month_analytics, month_status = _analytics_period_payload(
        scope, period_kind,
        operator_payload=operator_payload, model_payload=model_payload,
        date_from=period_from, date_to=data_to,
        lite=True,
    )
    if month_status != 200:
        return month_analytics
    approved_amount = float((month_analytics.get("totals") or {}).get("approved_amount") or 0)
    finance = dict(month_analytics.get("finance") or {})
    margin_percent = float(finance.get("margin_percent") or 0)
    payroll_total = float(finance.get("payroll_total") or 0)
    expense_total = float(finance.get("expense_total") or 0)
    net_profit = float(finance.get("net_profit") or 0)

    top_bottom = dict(month_analytics.get("top_bottom") or {})
    top_bottom["models"] = [
        row for row in (top_bottom.get("models") or [])
        if bool(row.get("is_active", True))
    ]
    top_bottom["operators"] = [
        row for row in (top_bottom.get("operators") or [])
        if bool(row.get("is_active", True))
    ]
    top_bottom["operators"].sort(key=lambda row: float(row.get("amount") or 0), reverse=True)
    top_bottom["operator_top"] = top_bottom["operators"][:3]
    top_bottom["operator_bottom"] = list(reversed(top_bottom["operators"][-3:]))
    prev_from, prev_data_to, prev_full_to = _elapsed_aligned_previous_period(
        period_kind, period_from, period_to, data_to
    )
    prev_amount = _income_amount_between(prev_from, prev_data_to)
    radar_prev_from, radar_prev_data_to, radar_prev_full_to = prev_from, prev_data_to, prev_full_to
    radar_prev_amount = prev_amount
    radar_prev_rows = income_repo.income_operator_daily_breakdown(
        radar_prev_from, radar_prev_data_to
    ) or []
    radar_prev_kind = period_kind if period_kind in ("first_half", "second_half", "month") else (
        "first_half" if int(radar_prev_from[8:10]) == 1 and int(radar_prev_full_to[8:10]) == 15
        else "second_half" if int(radar_prev_from[8:10]) == 16
        else "month"
    )
    radar_prev_ops = [
        {
            "name": str(row.get("operator_name") or "Оператор"),
            "amount": round(float(row.get("amount") or 0)),
            "meta": str(row.get("alt_label") or "-"),
            "photo_url": str(row.get("photo_url") or "").strip(),
            "avatar_color": str(row.get("avatar_color") or "").strip(),
            "delta_pct": None,
            "bar_pct": 0,
        }
        for row in radar_prev_rows
    ]
    if period_kind == "today":
        today = datetime.now(timezone.utc).date()
        today_str = today.isoformat()
        yesterday_str = (today - timedelta(days=1)).isoformat()
        current_amount = approved_amount
        compare_amount = radar_prev_amount
        current_ops = [
            {
                **row,
                "name": row.get("name") or "Оператор",
                "amount": round(float(row.get("amount") or 0)),
                "meta": row.get("meta") or "-",
                "delta_pct": None,
                "bar_pct": 0,
            }
            for row in (top_bottom.get("operators") or [])[:12]
        ]
        prev_ops = radar_prev_ops
        current_label = "Сегодня"
        prev_label = "Вчера"
        current_vs = "vs вчера"
        prev_vs = "vs позавчера"
        current_ops_title = "Чатеры сегодня"
        prev_ops_title = "Чатеры вчера"
    else:
        current_amount = approved_amount
        compare_amount = radar_prev_amount
        current_ops = [
            {
                **row,
                "name": row.get("name") or "Оператор",
                "amount": round(float(row.get("amount") or 0)),
                "meta": row.get("meta") or "-",
                "delta_pct": None,
                "bar_pct": 0,
            }
            for row in (top_bottom.get("operators") or [])[:12]
        ]
        prev_ops = radar_prev_ops
        current_label = _short_period_label(period_kind, period_from, period_to)
        prev_label = _short_period_label(radar_prev_kind, radar_prev_from, radar_prev_full_to)
        current_vs = "vs пред."
        prev_vs = ""
        current_ops_title = f"Чатеры {current_label}"
        prev_ops_title = f"Чатеры {prev_label}"

    goal_amount = float(agency_goal.get("display_goal_amount") or agency_goal.get("goal_amount") or 0)
    period_progress = int(round(approved_amount / goal_amount * 100)) if goal_amount > 0 else 0

    start_ts, end_ts = inclusive_date_range_bounds(period_from, data_to)
    previous_model_from, previous_model_data_to, _previous_model_full_to = (
        radar_prev_from,
        radar_prev_data_to,
        radar_prev_full_to,
    )
    model_where = (
        "WHERE COALESCE(ie.occurred_at, ie.created_at) >= %s "
        "AND COALESCE(ie.occurred_at, ie.created_at) < %s"
    )
    current_model_rows = income_repo.income_totals_by_model(
        model_where + " AND ie.status='approved'",
        inclusive_date_range_bounds(period_from, data_to),
    ) or []
    previous_model_rows = income_repo.income_totals_by_model(
        model_where + " AND ie.status='approved'",
        inclusive_date_range_bounds(previous_model_from, previous_model_data_to),
    ) or []
    team_health = _dashboard_team_health(scope, agency_goal)
    pace_buckets = team_health.get(
        "buckets", {"ahead": [], "on_track": [], "behind": []}
    )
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
                "label": str(row.get("label") or "-"),
                "amount": amount,
                "pct": int(round(amount / channel_total * 100)) if channel_total > 0 else 0,
            }
        )
    onlyfans_model_rows = income_repo.income_standard_totals_by_model(
        _approved_income_where(),
        (start_ts, end_ts),
    ) or []

    now = datetime.now(timezone.utc).isoformat()
    models = list(top_bottom.get("models") or [])
    operators = list(top_bottom.get("operators") or [])
    bottom_model = models[-1] if models else None
    bottom_op = operators[-1] if operators else None
    health = _dashboard_agency_health(
        approved_amount=approved_amount,
        goal_amount=goal_amount,
        margin_percent=margin_percent,
        team_health=team_health,
        current_model_rows=current_model_rows,
        previous_model_rows=previous_model_rows,
    )
    alerts = []
    forecast_block = _dashboard_forecast(
        approved_amount,
        agency_goal,
        margin_percent=margin_percent,
        period_from=period_from,
        period_to=period_to,
        data_to=data_to,
    )
    if goal_amount > 0 and float(forecast_block.get("gap") or 0) > 0:
        alerts.append({
            "tone": "warn",
            "icon": "🟡",
            "title": "Прогноз ниже цели",
            "desc": f"Нужно ещё {int(forecast_block.get('gap') or 0):,}".replace(",", " ") + f"$ · {forecast_block.get('days_left') or 0} дн.",
            "time": current_label,
        })
    if bottom_op and float(bottom_op.get("amount") or 0) >= 0:
        alerts.append({
            "tone": "info",
            "icon": "🔵",
            "title": f"{bottom_op.get('name') or 'Оператор'}: минимум за период",
            "desc": f"{int(float(bottom_op.get('amount') or 0)):,}".replace(",", " ") + "$",
            "time": current_label,
        })
    if bottom_model:
        alerts.append({
            "tone": "warn",
            "icon": "🟡",
            "title": f"{bottom_model.get('name') or 'Модель'}: аутсайдер периода",
            "desc": f"{int(float(bottom_model.get('amount') or 0)):,}".replace(",", " ") + "$",
            "time": current_label,
        })
    if not alerts:
        alerts.append({
            "tone": "info",
            "icon": "🔵",
            "title": "Нет алертов за период",
            "desc": f"{current_label}: {period_from} - {data_to}",
            "time": current_label,
        })

    return {
        "ok": True,
        "screen": "dashboard",
        "period": {
            "label": {
                "today": "Сегодня",
                "first_half": f"1–15 {_MONTHS_RU[int(period_from[5:7])]}",
                "second_half": f"16–конец {_MONTHS_RU[int(period_from[5:7])]}",
                "month": _period_label_ru(period_from, period_to),
            }.get(period_kind) or _period_label_ru(period_from, period_to),
            "kind": period_kind,
            "from": period_from,
            "to": period_to,
            "data_to": data_to,
            "month": (period_month or period_from[:7]),
            "timezone": "Europe/Kyiv",
            "as_of": now,
            "goal_from": goal_from,
            "goal_to": goal_to,
        },
        "radar": {
            "comparison": {
                "current": {
                    "label": current_label,
                    "from": period_from,
                    "to": data_to,
                    "data_to": data_to,
                    "amount": round(current_amount),
                    "delta_pct": _delta_percent(current_amount, compare_amount),
                    "operators_title": current_ops_title,
                    "operators": current_ops,
                },
                "previous": {
                    "label": prev_label,
                    "from": radar_prev_from,
                    "to": radar_prev_data_to,
                    "data_to": radar_prev_data_to,
                    "amount": round(radar_prev_amount),
                    "delta_pct": None,
                    "operators_title": prev_ops_title,
                    "operators": prev_ops,
                },
            },
            "today": {
                "label": current_label,
                "vs_label": current_vs,
                "operators_title": current_ops_title,
                "amount": round(current_amount),
                "delta_pct": _delta_percent(current_amount, compare_amount),
                "operators": current_ops,
            },
            "yesterday": {
                "label": prev_label,
                "vs_label": prev_vs,
                "operators_title": prev_ops_title,
                "amount": round(radar_prev_amount),
                "delta_pct": None,
                "operators": prev_ops,
                "previous_period": {
                    "from": radar_prev_from,
                    "to": radar_prev_data_to,
                    "data_to": radar_prev_data_to,
                    "kind": radar_prev_kind,
                },
            },
            "pace": {
                "progress_pct": period_progress,
                "pace_pct": period_progress,
                "goal_amount": round(goal_amount),
                "done_amount": round(approved_amount),
                "operators": pace_buckets,
            },
            "forecast": forecast_block,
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
                "breakdown": _dashboard_expense_breakdown(period_from, data_to),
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
        "health": health,
        "money_map": {
            "total": round(approved_amount),
            "channels": channels,
            "onlyfans_models": [
                {
                    "model_id": str(row.get("model_id") or ""),
                    "label": str(row.get("model_name") or "Модель"),
                    "amount": round(float(row.get("amount") or 0)),
                }
                for row in onlyfans_model_rows
            ],
        },
        "alerts": alerts,
        "top_bottom": top_bottom,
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
    period: str | None = None,
    period_month: str | None = None,
    custom_from: str | None = None,
    custom_to: str | None = None,
    use_cache: bool = True,
):
    t0 = time.perf_counter()
    if not bool(getattr(scope, "is_admin", False)):
        return {"ok": False, "error": "forbidden"}, 403, {"dashboard": (time.perf_counter() - t0) * 1000}
    if not str(period or "").strip():
        period = _current_dashboard_period_kind()

    cache_period = "|".join([
        str(period or ""), str(period_month or ""), str(custom_from or ""), str(custom_to or ""),
    ])
    cache_key = make_scope_key(scope, "dashboard", period=cache_period)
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
            period=period, period_month=period_month,
            custom_from=custom_from, custom_to=custom_to,
        )
    except Exception:
        logging.getLogger(__name__).exception("dashboard_build_failed")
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
