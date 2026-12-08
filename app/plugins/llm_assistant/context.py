"""Build read-only miniapp snapshots for the LLM assistant."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.services.access import AccessScope
from app.services.admin_permissions import get_admin_permissions, has_admin_permission
from app.services.goal_service import get_agency_goal_payload
from app.services.miniapp_view_models import (
    analytics_screen_payload,
    dashboard_screen_payload,
    income_screen_payload,
    salary_screen_payload,
    stats_screen_payload,
)
from app.services.team_service import teams_overview_payload

_DATA_HINTS = (
    "доход",
    "команд",
    "аналит",
    "цель",
    "зарплат",
    "оператор",
    "стат",
    "продаж",
    "выруч",
    "kpi",
    "отчёт",
    "отчет",
    "агентств",
    "модел",
    "payroll",
    "income",
    "salary",
    "dashboard",
    "mini app",
    "приложен",
    "внес",
    "факт",
    "период",
    "1-15",
    "1–15",
    "16-",
    "aiza",
    "айза",
)


def question_needs_snapshot(question: str) -> bool:
    """Heuristic: question likely needs miniapp business data."""
    q = (question or "").strip().lower()
    if not q:
        return False
    return any(hint in q for hint in _DATA_HINTS)


def resolve_analytics_period(question: str) -> str:
    q = (question or "").strip().lower()
    if "вчера" in q:
        return "yesterday"
    if "сегодня" in q:
        return "today"
    if "недел" in q:
        return "week"
    if "прошл" in q and "месяц" in q:
        return "prevmonth"
    return "month"


def _payload_block(result) -> dict[str, Any] | None:
    if not result:
        return None
    payload = result[0]
    status = result[1] if len(result) > 1 else 200
    if status != 200 or not isinstance(payload, dict) or not payload.get("ok", True):
        return None
    return payload


def _admin_payroll_pair(*, force_refresh: bool = True):
    from app.web.routes.payroll_routes import (
        _cached_model_payroll_payload,
        _cached_operator_payroll_payload,
    )

    operator_payload, _ = _cached_operator_payroll_payload(refresh=force_refresh)
    model_payload, _ = _cached_model_payroll_payload(refresh=force_refresh)
    return operator_payload, model_payload


def build_snapshot(scope: AccessScope, *, question: str = "", force_refresh: bool = True) -> dict[str, Any]:
    snapshot: dict[str, Any] = {
        "role": "owner" if scope.is_owner else "teamlead",
        "visible_team_ids": list(scope.visible_team_ids),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

    operator_payload, model_payload = None, None
    perms = get_admin_permissions(scope.user_id) if scope.is_admin else {}
    needs_payroll = scope.is_owner or has_admin_permission(
        perms, "can_manage_payroll", is_owner=scope.is_owner
    ) or has_admin_permission(perms, "can_view_analytics", is_owner=scope.is_owner)
    if needs_payroll:
        operator_payload, model_payload = _admin_payroll_pair(force_refresh=force_refresh)

    if scope.is_owner:
        agency_payload, _ = get_agency_goal_payload(can_edit=False)
        if isinstance(agency_payload, dict):
            snapshot["agency_goal"] = agency_payload.get("agency_goal")

        dashboard = _payload_block(dashboard_screen_payload(scope, use_cache=not force_refresh))
        if dashboard:
            snapshot["dashboard"] = dashboard

    teams = _payload_block(teams_overview_payload(scope))
    if teams:
        snapshot["teams"] = teams

    stats = _payload_block(stats_screen_payload(scope, use_cache=not force_refresh))
    if stats:
        snapshot["stats"] = stats

    period = resolve_analytics_period(question)
    if scope.is_owner or has_admin_permission(
        perms, "can_view_analytics", is_owner=scope.is_owner
    ):
        analytics = _payload_block(
            analytics_screen_payload(
                scope,
                period=period,
                operator_payload=operator_payload,
                model_payload=model_payload,
                use_cache=not force_refresh,
            )
        )
        if analytics:
            snapshot["analytics"] = analytics
            snapshot["analytics_period"] = period

    if needs_payroll:
        salary = _payload_block(
            salary_screen_payload(
                scope,
                operator_payload=operator_payload,
                model_payload=model_payload,
                use_cache=not force_refresh,
            )
        )
        if salary:
            snapshot["salary"] = salary

    income = _payload_block(income_screen_payload(scope, use_cache=not force_refresh))
    if income:
        snapshot["income"] = income

    return snapshot


def should_attach_app_context(question: str, history: list[dict[str, str]]) -> bool:
    if question_needs_snapshot(question):
        return True
    from app.plugins.llm_assistant.memory import looks_like_followup

    return looks_like_followup(question, history)
