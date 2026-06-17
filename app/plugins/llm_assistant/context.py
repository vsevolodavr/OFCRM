"""Build read-only miniapp snapshots for the LLM assistant."""
from __future__ import annotations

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
)


def question_needs_snapshot(question: str) -> bool:
    """Skip heavy DB snapshot for casual questions (Pushkin, small talk, etc.)."""
    q = (question or "").strip().lower()
    if not q:
        return False
    return any(hint in q for hint in _DATA_HINTS)


def _payload_block(result) -> dict[str, Any] | None:
    if not result:
        return None
    payload = result[0]
    status = result[1] if len(result) > 1 else 200
    if status != 200 or not isinstance(payload, dict) or not payload.get("ok", True):
        return None
    return payload


def build_snapshot(scope: AccessScope) -> dict[str, Any]:
    snapshot: dict[str, Any] = {
        "role": "owner" if scope.is_owner else "teamlead",
        "visible_team_ids": list(scope.visible_team_ids),
    }

    if scope.is_owner:
        agency_payload, _ = get_agency_goal_payload(can_edit=False)
        if isinstance(agency_payload, dict):
            snapshot["agency_goal"] = agency_payload.get("agency_goal")

        dashboard = _payload_block(dashboard_screen_payload(scope, use_cache=True))
        if dashboard:
            snapshot["dashboard"] = dashboard

    teams = _payload_block(teams_overview_payload(scope))
    if teams:
        snapshot["teams"] = teams

    stats = _payload_block(stats_screen_payload(scope, use_cache=True))
    if stats:
        snapshot["stats"] = stats

    perms = get_admin_permissions(scope.user_id) if scope.is_admin else {}
    if scope.is_owner or has_admin_permission(
        perms, "can_view_analytics", is_owner=scope.is_owner
    ):
        analytics = _payload_block(analytics_screen_payload(scope, use_cache=True))
        if analytics:
            snapshot["analytics"] = analytics

    if scope.is_owner or has_admin_permission(
        perms, "can_manage_payroll", is_owner=scope.is_owner
    ):
        salary = _payload_block(salary_screen_payload(scope, use_cache=True))
        if salary:
            snapshot["salary"] = salary

    income = _payload_block(income_screen_payload(scope, use_cache=True))
    if income:
        snapshot["income"] = income

    return snapshot
