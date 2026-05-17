from __future__ import annotations

from datetime import date

from app.repositories import miniapp_meta_repo
from app.repositories import teams_repo
from app.services.access import OWNER_TELEGRAM_IDS


def _str(v):
    return str(v) if v is not None else None


def _money(v):
    return round(float(v or 0), 2)


def _is_owner(scope) -> bool:
    return bool(getattr(scope, "is_owner", False) or getattr(scope, "can_edit_all_teams", False))


def _agency_name() -> str:
    return (miniapp_meta_repo.get_meta_value("agency_name", "OFBOT") or "OFBOT").strip() or "OFBOT"


def _can_edit_team(scope, team_id: str) -> bool:
    if _is_owner(scope) or bool(getattr(scope, "can_edit_all_teams", False)):
        return True
    return str(team_id) in {str(x) for x in (getattr(scope, "editable_team_ids", ()) or ())}


def _editable_team_id_set(scope) -> set[str]:
    return {str(x) for x in (getattr(scope, "editable_team_ids", ()) or ())}


def _can_teamlead_manage_members(scope, team) -> bool:
    if not team or _is_owner(scope):
        return False
    team_id = _str(team.get("id"))
    if not team_id or team_id not in _editable_team_id_set(scope):
        return False
    payload = team.get("payload_json") or {}
    return bool(payload.get("can_lead_manage_members"))


def _filter_assignable_operators(scope, operators: list[dict], manageable_team_ids: set[str]) -> list[dict]:
    if _is_owner(scope):
        return operators
    if not manageable_team_ids:
        return []
    return [
        operator
        for operator in operators
        if not _str(operator.get("current_team_id")) or _str(operator.get("current_team_id")) in manageable_team_ids
    ]


def _teamlead_payload(user: dict | None) -> dict | None:
    if not user:
        return None
    return {
        "user_id": _str(user.get("id")),
        "telegram_id": user.get("telegram_id"),
        "name": user.get("display_name") or user.get("username") or "Teamlead",
        "username": user.get("username") or "",
        "photo_url": user.get("photo_url") or "",
        "avatar_color": user.get("avatar_color") or "#2563eb",
    }


def _team_payload(team, members, goal, targets, metrics, operator_metrics, teamlead_users_by_id):
    team_id = _str(team.get("id"))
    team_members = [m for m in members if _str(m.get("team_id")) == team_id]
    team_goal = goal or {}
    goal_id = _str(team_goal.get("id"))
    target_rows = [t for t in targets if _str(t.get("goal_id")) == goal_id]
    target_by_operator = {_str(t.get("operator_id")): t for t in target_rows}
    metric = metrics.get(team_id, {})
    standard = _money(metric.get("standard_amount"))
    alt = _money(metric.get("alt_amount"))
    kpi = int(metric.get("kpi_count") or 0)
    goal_amount = _money(team_goal.get("goal_amount"))
    kpi_goal = int(team_goal.get("kpi_goal") or 0)
    total = standard + alt
    percent = round(total / goal_amount * 100) if goal_amount > 0 else 0
    payload = team.get("payload_json") or {}
    can_lead_manage = bool(payload.get("can_lead_manage_members"))
    teamlead_user_id = _str(payload.get("teamlead_user_id") or "")
    teamlead = _teamlead_payload(teamlead_users_by_id.get(teamlead_user_id))
    return {
        "id": team_id,
        "name": team.get("name") or "",
        "color": team.get("color") or "#2563eb",
        "avatar": team.get("avatar") or "",
        "sort_order": team.get("sort_order") or 100,
        "can_lead_manage_members": can_lead_manage,
        "teamlead_user_id": teamlead_user_id,
        "teamlead": teamlead,
        "goal": {
            "id": goal_id,
            "goal_amount": goal_amount,
            "kpi_goal": kpi_goal,
            "date_from": str(team_goal.get("date_from") or ""),
            "date_to": str(team_goal.get("date_to") or ""),
        } if team_goal else None,
        "metrics": {
            "standard_amount": standard,
            "alt_amount": alt,
            "kpi_count": kpi,
            "total_amount": total,
            "goal_percent": percent,
            "remaining_amount": max(0, round(goal_amount - total, 2)),
        },
        "members": [
            {
                "operator_id": _str(m.get("operator_id")),
                "telegram_id": m.get("telegram_id"),
                "name": m.get("display_name") or m.get("telegram_username") or "Operator",
                "username": m.get("telegram_username") or "",
                "photo_url": m.get("photo_url") or "",
                "role": m.get("role") or "operator",
                "is_active": bool(m.get("is_active", True)),
                "employment_status": "fired" if not bool(m.get("is_active", True)) else "active",
                "status_label": "УВОЛЕН" if not bool(m.get("is_active", True)) else "",
                "target_amount": _money((target_by_operator.get(_str(m.get("operator_id"))) or {}).get("target_amount")),
                "target_kpi": int((target_by_operator.get(_str(m.get("operator_id"))) or {}).get("target_kpi") or 0),
                "metrics": {
                    "standard_amount": _money((operator_metrics.get(_str(m.get("operator_id"))) or {}).get("standard_amount")),
                    "alt_amount": _money((operator_metrics.get(_str(m.get("operator_id"))) or {}).get("alt_amount")),
                    "kpi_count": int((operator_metrics.get(_str(m.get("operator_id"))) or {}).get("kpi_count") or 0),
                },
            }
            for m in team_members
        ],
    }


def teams_overview_payload(scope):
    if _is_owner(scope) or getattr(scope, "can_view_all_teams", False):
        teams = teams_repo.list_active_teams()
    else:
        visible = list(getattr(scope, "visible_team_ids", ()) or [])
        teams = [t for t in teams_repo.list_active_teams() if _str(t.get("id")) in {str(x) for x in visible}]
    team_ids = [_str(t.get("id")) for t in teams if t.get("id")]
    goals = teams_repo.list_active_goals(team_ids)
    goal_by_team = {_str(g.get("team_id")): g for g in goals}
    date_from, date_to = teams_repo.current_month_bounds()
    if goals:
        date_from = str(min(g.get("date_from") for g in goals if g.get("date_from")))
        date_to = str(max(g.get("date_to") for g in goals if g.get("date_to")))
    members = teams_repo.list_team_members(team_ids)
    targets = teams_repo.list_goal_targets([_str(g.get("id")) for g in goals if g.get("id")])
    metric_rows = teams_repo.list_team_period_metrics(team_ids, date_from, date_to)
    metrics = {_str(r.get("team_id")): r for r in metric_rows}
    operator_ids = [_str(m.get("operator_id")) for m in members if m.get("operator_id")]
    op_metric_rows = teams_repo.list_operator_period_metrics(operator_ids, date_from, date_to)
    operator_metrics = {_str(r.get("operator_id")): r for r in op_metric_rows}
    teamlead_users = (
        teams_repo.list_active_teamlead_users()
        if (_is_owner(scope) or getattr(scope, "is_admin", False) or getattr(scope, "can_view_all_teams", False))
        else []
    )
    teamlead_users = [u for u in teamlead_users if int(u.get("telegram_id") or 0) not in OWNER_TELEGRAM_IDS]
    teamlead_users_by_id = {_str(u.get("id")): u for u in teamlead_users if u.get("id")}
    team_payloads = [
        _team_payload(team, members, goal_by_team.get(_str(team.get("id"))), targets, metrics, operator_metrics, teamlead_users_by_id)
        for team in teams
    ]
    manageable_team_ids = {
        _str(team.get("id"))
        for team in teams
        if _can_teamlead_manage_members(scope, team)
    }
    can_manage_members = bool(_is_owner(scope) or manageable_team_ids)
    operators = []
    if can_manage_members:
        operators = _filter_assignable_operators(
            scope,
            teams_repo.list_active_operators_for_team_builder(),
            manageable_team_ids,
        )
    return {
        "ok": True,
        "role": "owner" if _is_owner(scope) else ("teamlead" if getattr(scope, "is_admin", False) else "operator"),
        "is_owner": _is_owner(scope),
        "agency_name": _agency_name(),
        "can_edit_all_teams": bool(_is_owner(scope) or getattr(scope, "can_edit_all_teams", False)),
        "visible_team_ids": list(getattr(scope, "visible_team_ids", ()) or []),
        "editable_team_ids": list(getattr(scope, "editable_team_ids", ()) or []),
        "manageable_team_ids": sorted(x for x in manageable_team_ids if x),
        "period": {"date_from": date_from, "date_to": date_to},
        "teams": team_payloads,
        "operators": [
            {
                "operator_id": _str(o.get("id")),
                "telegram_id": o.get("telegram_id"),
                "name": o.get("display_name") or o.get("telegram_username") or "Operator",
                "username": o.get("telegram_username") or "",
                "photo_url": o.get("photo_url") or "",
                "current_team_id": _str(o.get("current_team_id")),
                "current_team_name": o.get("current_team_name") or "",
                "current_team_color": o.get("current_team_color") or "",
            }
            for o in operators
        ],
        "teamleads": [
            _teamlead_payload(u)
            for u in teamlead_users
        ],
    }, 200


def update_agency_settings_payload(data: dict, scope, user_id: str):
    if not _is_owner(scope):
        return {"ok": False, "error": "forbidden"}, 403
    name = " ".join(str(data.get("agency_name") or "").strip().split())
    if not name:
        return {"ok": False, "error": "agency_name_required"}, 400
    if len(name) > 80:
        return {"ok": False, "error": "agency_name_too_long"}, 400
    row = miniapp_meta_repo.upsert_meta_value("agency_name", name)
    return {"ok": True, "agency_name": row.get("value") or name}, 200


def save_team_payload(data: dict, scope, user_id: str):
    team_id = (data.get("id") or "").strip()
    existing_team = teams_repo.get_team(team_id) if team_id else None

    if not _is_owner(scope):
        if not existing_team:
            return {"ok": False, "error": "owner_required"}, 403
        if not _can_teamlead_manage_members(scope, existing_team):
            return {"ok": False, "error": "forbidden"}, 403
        members = [str(x) for x in (data.get("operator_ids") or []) if x]
        allowed_operator_ids = {
            _str(o.get("id"))
            for o in teams_repo.list_active_operators_for_team_builder()
            if _str(o.get("id")) and (not _str(o.get("current_team_id")) or _str(o.get("current_team_id")) == team_id)
        }
        invalid_members = [operator_id for operator_id in members if operator_id not in allowed_operator_ids]
        if invalid_members:
            return {"ok": False, "error": "operator_not_available_for_team"}, 409
        teams_repo.replace_team_members(team_id, members)
        payload, status = teams_overview_payload(scope)
        payload["saved_team_id"] = team_id
        return payload, status

    name = (data.get("name") or "").strip()
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    color = (data.get("color") or "#2563eb").strip()[:32]
    avatar = (data.get("avatar") or "").strip()[:16]
    can_lead_manage = bool(data.get("can_lead_manage_members"))
    teamlead_user_id = (data.get("teamlead_user_id") or "").strip()
    if teamlead_user_id:
        active_teamlead_ids = {_str(u.get("id")) for u in teams_repo.list_active_teamlead_users()}
        if teamlead_user_id not in active_teamlead_ids:
            return {"ok": False, "error": "teamlead_user_not_available"}, 409
    if team_id:
        team = teams_repo.update_team(team_id, name, color, avatar, can_lead_manage, user_id, teamlead_user_id)
        if not team:
            return {"ok": False, "error": "team_not_found"}, 404
    else:
        team = teams_repo.create_team(name, color, avatar, can_lead_manage, user_id, teamlead_user_id)
        team_id = _str(team.get("id"))
    members = [str(x) for x in (data.get("operator_ids") or []) if x]
    teams_repo.replace_team_members(team_id, members)
    goal_data = data.get("goal") or {}
    if goal_data:
        goal_amount = _money(goal_data.get("goal_amount"))
        targets = goal_data.get("targets") or []
        total_targets = round(sum(_money(t.get("target_amount")) for t in targets), 2)
        if targets and total_targets != goal_amount:
            return {"ok": False, "error": "goal_distribution_mismatch", "distributed": total_targets, "goal_amount": goal_amount}, 400
        date_from = (goal_data.get("date_from") or date.today().replace(day=1).isoformat()).strip()
        date_to = (goal_data.get("date_to") or teams_repo.current_month_bounds()[1]).strip()
        goal = teams_repo.upsert_team_goal(team_id, goal_amount, int(goal_data.get("kpi_goal") or 0), date_from, date_to, user_id)
        teams_repo.replace_goal_targets(_str(goal.get("id")), targets, user_id)
    payload, status = teams_overview_payload(scope)
    payload["saved_team_id"] = team_id
    return payload, status


def save_team_goal_payload(team_id: str, data: dict, scope, user_id: str):
    if not _can_edit_team(scope, team_id):
        return {"ok": False, "error": "forbidden"}, 403
    team = teams_repo.get_team(team_id)
    if not team:
        return {"ok": False, "error": "team_not_found"}, 404
    goal_amount = _money(data.get("goal_amount"))
    targets = data.get("targets") or []
    total_targets = round(sum(_money(t.get("target_amount")) for t in targets), 2)
    if targets and total_targets != goal_amount:
        return {"ok": False, "error": "goal_distribution_mismatch", "distributed": total_targets, "goal_amount": goal_amount}, 400
    date_from = (data.get("date_from") or teams_repo.current_month_bounds()[0]).strip()
    date_to = (data.get("date_to") or teams_repo.current_month_bounds()[1]).strip()
    goal = teams_repo.upsert_team_goal(team_id, goal_amount, int(data.get("kpi_goal") or 0), date_from, date_to, user_id)
    teams_repo.replace_goal_targets(_str(goal.get("id")), targets, user_id)
    return teams_overview_payload(scope)
