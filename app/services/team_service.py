from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

from app.repositories import miniapp_meta_repo
from app.repositories import teams_repo
from app.services.access import OWNER_TELEGRAM_IDS, primary_team_id
from app.services.goal_service import is_calendar_goal_period


def _str(v):
    return str(v) if v is not None else None


def _money(v):
    return round(float(v or 0), 2)


def _team_goal_history_item(row: dict) -> dict:
    payload = _payload_json_dict(row.get("payload_json"))
    snapshot = payload.get("snapshot") if isinstance(payload.get("snapshot"), dict) else {}
    operators = snapshot.get("operators") if isinstance(snapshot.get("operators"), list) else []
    normalized_operators = []
    for operator in operators:
        if not isinstance(operator, dict):
            continue
        target = _money(operator.get("target_amount", operator.get("target")))
        total = _money(operator.get("total_amount"))
        if not total:
            total = _money(operator.get("standard_amount")) + _money(operator.get("alt_amount"))
        pct = int(operator.get("pct") or (round(total / target * 100) if target > 0 else 0))
        status = str(operator.get("status") or "")
        if not status:
            status = "overperformed" if target > 0 and total > target else (
                "completed" if target > 0 and total >= target else
                "underperformed" if target > 0 else "no_target"
            )
        normalized_operators.append({
            "operator_id": _str(operator.get("operator_id")),
            "telegram_id": operator.get("telegram_id"),
            "name": operator.get("name") or "Оператор",
            "target": target,
            "total": total,
            "pct": pct,
            "status": status,
            "standard_amount": _money(operator.get("standard_amount")),
            "alt_amount": _money(operator.get("alt_amount")),
            "kpi_target_total": int(operator.get("kpi_target_total", operator.get("target_kpi")) or 0),
            "kpi_done_total": int(operator.get("kpi_done_total") or operator.get("kpi_count") or 0),
            "kpi_targets_by_subtype": operator.get("kpi_targets_by_subtype") or {},
            "kpi_done_by_subtype": operator.get("kpi_done_by_subtype") or {},
        })
    return {
        "id": _str(row.get("id")),
        "goal_id": _str(snapshot.get("goal_id") or row.get("id")),
        "team_id": _str(snapshot.get("team_id") or row.get("team_id")),
        "team_name": snapshot.get("team_name") or "",
        "goal_amount": _money(snapshot.get("goal_amount", row.get("goal_amount"))),
        "date_from": str(snapshot.get("date_from") or row.get("date_from") or ""),
        "date_to": str(snapshot.get("date_to") or row.get("date_to") or ""),
        "team_total": _money(snapshot.get("team_total")),
        "team_pct": int(snapshot.get("goal_percent") or 0),
        "standard_amount": _money(snapshot.get("standard_amount")),
        "alt_amount": _money(snapshot.get("alt_amount")),
        "kpi_count": int(snapshot.get("kpi_count") or 0),
        "close_reason": payload.get("close_reason") or "",
        "fixed_at": payload.get("closed_at") or row.get("updated_at") or row.get("created_at"),
        "fixed_by_user_id": payload.get("closed_by_user_id"),
        "details_available": bool(operators),
        "operators": normalized_operators,
    }


def _payload_json_dict(raw):
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception:
            return {}
    return {}


def _archive_operator_row(member: dict) -> dict:
    return {
        "operator_id": _str(member.get("operator_id")),
        "name": member.get("display_name") or member.get("telegram_username") or "Operator",
        "telegram_id": member.get("telegram_id"),
        "role": member.get("role") or "operator",
    }


def _archive_operators_snapshot(team_id: str, payload_raw, closed_at) -> list[dict]:
    payload = _payload_json_dict(payload_raw)
    saved = payload.get("operators")
    if isinstance(saved, list) and saved:
        return [
            {
                "operator_id": _str(row.get("operator_id")),
                "name": row.get("name") or "Operator",
                "telegram_id": row.get("telegram_id"),
                "role": row.get("role") or "operator",
            }
            for row in saved
            if row.get("operator_id") or row.get("name")
        ]
    rows = teams_repo.list_team_members_disband_snapshot(team_id, closed_at)
    operators = [_archive_operator_row(row) for row in rows if row.get("operator_id")]
    if operators:
        return operators
    rows = teams_repo.list_team_members_disband_snapshot(team_id, None)
    return [_archive_operator_row(row) for row in rows if row.get("operator_id")]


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


def _build_teamlead_assignments(active_teams: list[dict]) -> dict[str, list[dict]]:
    """Map teamlead user_id -> teams he leads (a team may have several teamleads)."""
    out: dict[str, list[dict]] = {}
    for team in active_teams or []:
        team_id = _str(team.get("id"))
        if not team_id:
            continue
        payload = team.get("payload_json") or {}
        if not isinstance(payload, dict):
            payload = {}
        for lead_id in teams_repo.team_lead_ids(payload):
            out.setdefault(lead_id, []).append(
                {"id": team_id, "name": team.get("name") or "Команда"}
            )
    for lead_id in out:
        out[lead_id].sort(key=lambda x: (x.get("name") or "").lower())
    return out


def _teamlead_payload(user: dict | None, assigned_teams: list[dict] | None = None) -> dict | None:
    if not user:
        return None
    teams = assigned_teams or []
    return {
        "user_id": _str(user.get("id")),
        "telegram_id": user.get("telegram_id"),
        "name": user.get("display_name") or user.get("username") or "Teamlead",
        "username": user.get("username") or "",
        "photo_url": user.get("photo_url") or "",
        "avatar_color": user.get("avatar_color") or "#2563eb",
        "assigned_team_ids": [_str(t.get("id")) for t in teams if t.get("id")],
        "assigned_teams": teams,
        "assigned_team_count": len(teams),
    }


def _build_kpi_target_map(rows: list[dict]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for row in rows or []:
        operator_id = _str(row.get("operator_id"))
        subtype = str(row.get("subtype") or "").strip()
        if not operator_id or not subtype:
            continue
        target_count = int(row.get("target_count") or 0)
        if target_count <= 0:
            continue
        per_op = out.setdefault(operator_id, {})
        per_op[subtype] = target_count
    return out


def _build_kpi_done_map(rows: list[dict]) -> dict[str, dict[str, int]]:
    out: dict[str, dict[str, int]] = {}
    for row in rows or []:
        operator_id = _str(row.get("operator_id"))
        subtype = str(row.get("subtype") or "").strip()
        if not operator_id or not subtype:
            continue
        done_count = int(row.get("done_count") or 0)
        if done_count < 0:
            continue
        per_op = out.setdefault(operator_id, {})
        per_op[subtype] = done_count
    return out


def _normalize_kpi_rows(raw_kpi_targets, fallback_targets) -> list[dict]:
    rows: list[dict] = []
    if isinstance(raw_kpi_targets, list):
        for item in raw_kpi_targets:
            if not isinstance(item, dict):
                continue
            operator_id = str(item.get("operator_id") or "").strip()
            if not operator_id:
                continue
            goals = item.get("goals") or {}
            if isinstance(goals, dict):
                for subtype, target_count in goals.items():
                    subtype = str(subtype or "").strip()
                    if not subtype:
                        continue
                    try:
                        parsed_target = int(target_count or 0)
                    except Exception:
                        parsed_target = 0
                    if parsed_target <= 0:
                        continue
                    rows.append({"operator_id": operator_id, "subtype": subtype, "target_count": parsed_target})
    if rows:
        return rows
    for target in fallback_targets or []:
        operator_id = str(target.get("operator_id") or "").strip()
        if not operator_id:
            continue
        parsed_target = int(target.get("target_kpi") or 0)
        if parsed_target <= 0:
            continue
        rows.append({"operator_id": operator_id, "subtype": "KPI", "target_count": parsed_target})
    return rows


def _goal_period_bounds(goal, default_from: str, default_to: str) -> tuple[str, str]:
    if goal and goal.get("date_from") and goal.get("date_to"):
        return str(goal.get("date_from")), str(goal.get("date_to"))
    return default_from, default_to


def _valid_goal_period(date_from: str, date_to: str) -> bool:
    try:
        parsed_from = datetime.strptime(date_from, "%Y-%m-%d").date()
        parsed_to = datetime.strptime(date_to, "%Y-%m-%d").date()
    except Exception:
        return False
    return is_calendar_goal_period(parsed_from, parsed_to)


def _allowed_next_goal_periods(team_id: str) -> set[tuple[str, str]]:
    latest = teams_repo.get_latest_goal(team_id)
    if latest and latest.get("status") == "active":
        return {(str(latest.get("date_from")), str(latest.get("date_to")))}
    today = datetime.now(timezone.utc).date()
    if latest and latest.get("date_to"):
        try:
            start = datetime.strptime(str(latest.get("date_to")), "%Y-%m-%d").date() + timedelta(days=1)
        except Exception:
            start = today
    else:
        start = date(today.year, today.month, 1 if today.day <= 15 else 16)
    month_end = date(
        start.year + (1 if start.month == 12 else 0),
        1 if start.month == 12 else start.month + 1,
        1,
    ) - timedelta(days=1)
    if start.day <= 1:
        return {
            (date(start.year, start.month, 1).isoformat(), date(start.year, start.month, 15).isoformat()),
            (date(start.year, start.month, 1).isoformat(), month_end.isoformat()),
        }
    return {(date(start.year, start.month, 16).isoformat(), month_end.isoformat())}


def _validate_next_goal_period(team_id: str, date_from: str, date_to: str) -> bool:
    return (date_from, date_to) in _allowed_next_goal_periods(team_id)


def _goal_days_elapsed(date_from: str, date_to: str) -> int:
    try:
        dt_from = datetime.strptime(str(date_from), "%Y-%m-%d").date()
        dt_to = datetime.strptime(str(date_to), "%Y-%m-%d").date()
    except Exception:
        return 1
    now_d = datetime.now(timezone.utc).date()
    days_total = (dt_to - dt_from).days + 1
    if now_d < dt_from:
        return 0
    if now_d > dt_to:
        return max(days_total, 1)
    return max((now_d - dt_from).days + 1, 1)


def _team_daily_stats(daily_rows: list, *, total_amount: float, date_from: str, date_to: str) -> dict:
    daily = []
    best_day = None
    worst_day = None
    for row in daily_rows or []:
        d = str(row.get("d") or "")
        if not d:
            continue
        v = float(row.get("total") or 0)
        item = {"date": d, "amount": round(v)}
        daily.append(item)
        if v <= 0:
            continue
        if not best_day or v > float(best_day["amount"]):
            best_day = item
        if not worst_day or v < float(worst_day["amount"]):
            worst_day = item
    days_elapsed = _goal_days_elapsed(date_from, date_to)
    return {
        "daily": daily,
        "best_day": best_day,
        "worst_day": worst_day,
        "avg_per_day": round(total_amount / max(days_elapsed, 1)),
    }


def _load_period_metrics_by_team(teams, goal_by_team, members, default_from: str, default_to: str):
    team_to_period: dict[str, tuple[str, str]] = {}
    period_to_team_ids: dict[tuple[str, str], list[str]] = {}
    for team in teams:
        team_id = _str(team.get("id"))
        period = _goal_period_bounds(goal_by_team.get(team_id), default_from, default_to)
        team_to_period[team_id] = period
        period_to_team_ids.setdefault(period, []).append(team_id)

    metrics: dict[str, dict] = {}
    for (date_from, date_to), batch_team_ids in period_to_team_ids.items():
        for row in teams_repo.list_team_period_metrics(batch_team_ids, date_from, date_to):
            metrics[_str(row.get("team_id"))] = row

    period_to_operator_ids: dict[tuple[str, str], set[str]] = {}
    for member in members:
        team_id = _str(member.get("team_id"))
        operator_id = _str(member.get("operator_id"))
        if not operator_id:
            continue
        period = team_to_period.get(team_id, (default_from, default_to))
        period_to_operator_ids.setdefault(period, set()).add(operator_id)

    operator_metrics: dict[str, dict] = {}
    kpi_done_map: dict[str, dict] = {}
    for (date_from, date_to), operator_ids in period_to_operator_ids.items():
        op_list = sorted(operator_ids)
        if not op_list:
            continue
        for row in teams_repo.list_operator_period_metrics(op_list, date_from, date_to):
            operator_metrics[_str(row.get("operator_id"))] = row
        kpi_done_rows = teams_repo.list_operator_kpi_fact(op_list, date_from, date_to)
        kpi_done_map.update(_build_kpi_done_map(kpi_done_rows))

    daily_by_team: dict[str, list] = {}
    for (date_from, date_to), batch_team_ids in period_to_team_ids.items():
        for row in teams_repo.list_team_daily_totals(batch_team_ids, date_from, date_to):
            team_id = _str(row.get("team_id"))
            daily_by_team.setdefault(team_id, []).append(row)

    return metrics, operator_metrics, kpi_done_map, daily_by_team


def _team_payload(team, members, goal, targets, kpi_targets_map, metrics, operator_metrics, kpi_done_map, teamlead_users_by_id, daily_by_team=None):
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
    team_kpi_targets = {
        _str(m.get("operator_id")): (kpi_targets_map.get(_str(m.get("operator_id"))) or {})
        for m in team_members
    }
    kpi_goal = sum(sum(int(v or 0) for v in per_op.values()) for per_op in team_kpi_targets.values())
    total = standard + alt
    percent = round(total / goal_amount * 100) if goal_amount > 0 else 0
    goal_from = str(team_goal.get("date_from") or "")
    goal_to = str(team_goal.get("date_to") or "")
    daily_stats = _team_daily_stats(
        (daily_by_team or {}).get(team_id) or [],
        total_amount=total,
        date_from=goal_from,
        date_to=goal_to,
    )
    payload = team.get("payload_json") or {}
    if not isinstance(payload, dict):
        payload = {}
    can_lead_manage = bool(payload.get("can_lead_manage_members"))
    can_lead_set_goal = bool(payload.get("can_lead_set_goal", True))
    can_lead_set_kpi = bool(payload.get("can_lead_set_kpi", True))
    can_lead_set_period = bool(payload.get("can_lead_set_period", True))
    # A team may have several teamleads; "teamlead" stays the first one for older screens.
    teamlead_user_ids = [x for x in teams_repo.team_lead_ids(payload) if x in teamlead_users_by_id]
    teamlead_user_id = teamlead_user_ids[0] if teamlead_user_ids else _str(payload.get("teamlead_user_id") or "")
    teamlead = _teamlead_payload(teamlead_users_by_id.get(teamlead_user_id))
    teamleads = [_teamlead_payload(teamlead_users_by_id.get(x)) for x in teamlead_user_ids]
    return {
        "id": team_id,
        "name": team.get("name") or "",
        "color": team.get("color") or "#2563eb",
        "avatar": team.get("avatar") or "",
        "photo_url": str(payload.get("photo_url") or ""),
        "sort_order": team.get("sort_order") or 100,
        "can_lead_manage_members": can_lead_manage,
        "can_lead_set_goal": can_lead_set_goal,
        "can_lead_set_kpi": can_lead_set_kpi,
        "can_lead_set_period": can_lead_set_period,
        "teamlead_user_id": teamlead_user_id,
        "teamlead": teamlead,
        "teamlead_user_ids": teamlead_user_ids,
        "team_leads": [x for x in teamleads if x],
        "bonus_scheme": str(payload.get("bonus_scheme") or "none"),  # spec item 9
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
            "kpi_target_total": int(kpi_goal),
            "total_amount": total,
            "goal_percent": percent,
            "remaining_amount": max(0, round(goal_amount - total, 2)),
            "avg_per_day": daily_stats["avg_per_day"],
            "best_day": daily_stats["best_day"],
            "worst_day": daily_stats["worst_day"],
            "daily": daily_stats["daily"],
        },
        "members": [
            {
                "operator_id": _str(m.get("operator_id")),
                "telegram_id": m.get("telegram_id"),
                "name": m.get("display_name") or m.get("telegram_username") or "Operator",
                "username": m.get("telegram_username") or "",
                "photo_url": m.get("photo_url") or "",
                "avatar_color": m.get("avatar_color") or "",
                "role": m.get("role") or "operator",
                "is_active": bool(m.get("is_active", True)),
                "employment_status": "fired" if not bool(m.get("is_active", True)) else "active",
                "status_label": "УВОЛЕН" if not bool(m.get("is_active", True)) else "",
                "target_amount": _money((target_by_operator.get(_str(m.get("operator_id"))) or {}).get("target_amount")),
                "target_kpi": int(sum((team_kpi_targets.get(_str(m.get("operator_id"))) or {}).values()) or 0),
                "kpi_target_total": int(sum((team_kpi_targets.get(_str(m.get("operator_id"))) or {}).values()) or 0),
                "kpi_targets_by_subtype": team_kpi_targets.get(_str(m.get("operator_id"))) or {},
                "kpi_done_by_subtype": kpi_done_map.get(_str(m.get("operator_id"))) or {},
                "kpi_done_total": int(sum((kpi_done_map.get(_str(m.get("operator_id"))) or {}).values()) or 0),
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
    default_from, default_to = teams_repo.current_month_bounds()
    members = teams_repo.list_team_members(team_ids)
    targets = teams_repo.list_goal_targets([_str(g.get("id")) for g in goals if g.get("id")])
    kpi_targets_rows = teams_repo.list_goal_kpi_targets([_str(g.get("id")) for g in goals if g.get("id")])
    kpi_targets_map = _build_kpi_target_map(kpi_targets_rows)
    metrics, operator_metrics, kpi_done_map, daily_by_team = _load_period_metrics_by_team(
        teams,
        goal_by_team,
        members,
        default_from,
        default_to,
    )
    teamlead_users = (
        teams_repo.list_active_teamlead_users()
        if (_is_owner(scope) or getattr(scope, "is_admin", False) or getattr(scope, "can_view_all_teams", False))
        else []
    )
    teamlead_users = [u for u in teamlead_users if int(u.get("telegram_id") or 0) not in OWNER_TELEGRAM_IDS]
    teamlead_users_by_id = {_str(u.get("id")): u for u in teamlead_users if u.get("id")}
    assignment_source = (
        teams_repo.list_active_teams()
        if teamlead_users
        else []
    )
    teamlead_assignments = _build_teamlead_assignments(assignment_source)
    team_payloads = [
        _team_payload(
            team,
            members,
            goal_by_team.get(_str(team.get("id"))),
            targets,
            kpi_targets_map,
            metrics,
            operator_metrics,
            kpi_done_map,
            teamlead_users_by_id,
            daily_by_team,
        )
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
    all_operators_state = teams_repo.list_active_operators_for_team_builder()
    free_operators_raw = [
        o for o in all_operators_state if not _str(o.get("current_team_id"))
    ]
    show_free_operators = bool(
        _is_owner(scope)
        or getattr(scope, "can_view_all_teams", False)
        or can_manage_members
    )
    operator_id = getattr(scope, "operator_id", None)
    editable_team_ids = list(getattr(scope, "editable_team_ids", ()) or [])
    return {
        "ok": True,
        "role": "owner" if _is_owner(scope) else ("teamlead" if getattr(scope, "is_admin", False) else "operator"),
        "is_owner": _is_owner(scope),
        "agency_name": _agency_name(),
        "can_view_all_teams": bool(getattr(scope, "can_view_all_teams", False) or _is_owner(scope)),
        "can_edit_all_teams": bool(_is_owner(scope) or getattr(scope, "can_edit_all_teams", False)),
        "visible_team_ids": list(getattr(scope, "visible_team_ids", ()) or []),
        "editable_team_ids": editable_team_ids,
        "my_assigned_team_ids": editable_team_ids if getattr(scope, "is_admin", False) and not _is_owner(scope) else [],
        "manageable_team_ids": sorted(x for x in manageable_team_ids if x),
        "has_team": bool(primary_team_id(operator_id)) if operator_id else False,
        "primary_team_id": primary_team_id(operator_id),
        "free_operators_count": len(free_operators_raw) if show_free_operators else 0,
        "free_operators": [
            {
                "operator_id": _str(o.get("id")),
                "telegram_id": o.get("telegram_id"),
                "name": o.get("display_name") or o.get("telegram_username") or "Operator",
                "username": o.get("telegram_username") or "",
                "photo_url": o.get("photo_url") or "",
            }
            for o in free_operators_raw
        ]
        if show_free_operators
        else [],
        "period": {"date_from": default_from, "date_to": default_to},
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
            _teamlead_payload(u, teamlead_assignments.get(_str(u.get("id")) or "", []))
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


def _membership_days(joined_at, left_at) -> int:
    if not joined_at:
        return 0
    if isinstance(joined_at, str):
        try:
            joined_at = datetime.fromisoformat(joined_at.replace("Z", "+00:00"))
        except Exception:
            return 0
    end = left_at or datetime.now(timezone.utc)
    if isinstance(end, str):
        try:
            end = datetime.fromisoformat(end.replace("Z", "+00:00"))
        except Exception:
            end = datetime.now(timezone.utc)
    if joined_at.tzinfo is None:
        joined_at = joined_at.replace(tzinfo=timezone.utc)
    if end.tzinfo is None:
        end = end.replace(tzinfo=timezone.utc)
    return max(0, (end.date() - joined_at.date()).days)


def _emit_roster_change(
    event_type: str,
    team_id: str,
    team_name: str,
    operator_id: str,
    operator_name: str,
    actor_user_id: str,
    actor_name: str,
    *,
    participation_days: int = 0,
    deposited_amount: float = 0,
    earned_amount: float = 0,
):
    from app.services.runtime_support_service import insert_operator_notification

    if event_type == "member_removed":
        title = f"Оператор {operator_name} исключён из команды {team_name}"
        body = (
            f"Участие {participation_days} дн. Вложено {_money(deposited_amount)}, "
            f"заработано {_money(earned_amount)}. Действие: {actor_name}"
        )
        op_title = f"Исключение из команды {team_name}"
        op_body = f"Вас исключили из команды {team_name}. Инициатор: {actor_name}."
    else:
        title = f"Оператор {operator_name} добавлен в команду {team_name}"
        body = f"Действие: {actor_name}"
        op_title = f"Добавление в команду {team_name}"
        op_body = f"Вас добавили в команду {team_name}. Инициатор: {actor_name}."

    payload = {
        "team_id": team_id,
        "team_name": team_name,
        "operator_id": operator_id,
        "operator_name": operator_name,
        "actor_user_id": actor_user_id,
        "actor_name": actor_name,
        "participation_days": participation_days,
        "deposited_amount": _money(deposited_amount),
        "earned_amount": _money(earned_amount),
        "kind": event_type,
    }
    try:
        teams_repo.insert_team_roster_event(
            event_type,
            team_id,
            operator_id,
            actor_user_id,
            payload,
        )
    except Exception as exc:
        print(f"[team_roster] insert failed: {exc}")
        raise
    insert_operator_notification(
        operator_id,
        op_title,
        op_body,
        {
            **payload,
            "target": "operator",
            "require_action": False,
            "kind": "team_roster",
        },
        related_entity_type="team_roster",
        related_entity_id=team_id,
    )


def _replace_team_members_with_roster_events(
    team_id: str,
    team_name: str,
    members: list[str],
    user_id: str,
    *,
    emit_roster: bool,
) -> dict:
    prev_ids = teams_repo.list_active_member_operator_ids(team_id) if emit_roster else []
    removed_stints: dict[str, dict] = {}
    if emit_roster:
        new_set = set(members)
        for op_id in prev_ids:
            if op_id not in new_set:
                stint = teams_repo.get_member_stint(team_id, op_id, active_only=True)
                if stint:
                    removed_stints[op_id] = dict(stint)

    teams_repo.replace_team_members(team_id, members)
    changes = {"added": 0, "removed": 0}
    if not emit_roster:
        return changes

    actor_name = teams_repo.get_user_display_name(user_id)
    prev_set = set(prev_ids)
    new_set = set(members)
    for op_id in members:
        if op_id in prev_set:
            continue
        op_name = teams_repo.get_operator_display_name(op_id)
        _emit_roster_change(
            "member_added",
            team_id,
            team_name,
            op_id,
            op_name,
            user_id,
            actor_name,
        )
        changes["added"] += 1
    for op_id in prev_ids:
        if op_id in new_set:
            continue
        stint = removed_stints.get(op_id) or teams_repo.get_member_stint(team_id, op_id, active_only=False) or {}
        joined_at = stint.get("joined_at")
        left_at = stint.get("left_at")
        totals = teams_repo.operator_stint_income_totals(op_id, joined_at, left_at)
        op_name = teams_repo.get_operator_display_name(op_id)
        _emit_roster_change(
            "member_removed",
            team_id,
            team_name,
            op_id,
            op_name,
            user_id,
            actor_name,
            participation_days=_membership_days(joined_at, left_at),
            deposited_amount=_money(totals.get("deposited_amount")),
            earned_amount=_money(totals.get("earned_amount")),
        )
        changes["removed"] += 1
    return changes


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
        team_name = (existing_team.get("name") or "").strip() or "Команда"
        roster_changes = _replace_team_members_with_roster_events(
            team_id,
            team_name,
            members,
            user_id,
            emit_roster=True,
        )
        teams_repo.ensure_goal_targets_for_members(team_id, members, user_id)
        payload, status = teams_overview_payload(scope)
        payload["saved_team_id"] = team_id
        payload["roster_changes"] = roster_changes
        return payload, status

    name = (data.get("name") or "").strip()
    if not name:
        return {"ok": False, "error": "name_required"}, 400
    color = (data.get("color") or "#2563eb").strip()[:32]
    avatar = (data.get("avatar") or "").strip()[:16]
    photo_url = str(data.get("photo_url") or "").strip()[:400000]
    can_lead_manage = bool(data.get("can_lead_manage_members"))
    can_lead_set_goal = bool(data.get("can_lead_set_goal", True))
    can_lead_set_kpi = bool(data.get("can_lead_set_kpi", True))
    can_lead_set_period = bool(data.get("can_lead_set_period", True))
    teamlead_user_id = (data.get("teamlead_user_id") or "").strip()
    if isinstance(data.get("teamlead_user_ids"), list):
        teamlead_user_ids = [str(x or "").strip() for x in data["teamlead_user_ids"] if str(x or "").strip()]
        teamlead_user_id = teamlead_user_ids[0] if teamlead_user_ids else ""
    else:
        # A client that knows only one teamlead: it sets the first one, the other teamleads stay.
        teamlead_user_ids = [teamlead_user_id] if teamlead_user_id else []
        if team_id and teamlead_user_id:
            current = teams_repo.get_team(team_id) or {}
            teamlead_user_ids += teams_repo.team_lead_ids(current.get("payload_json") or {})[1:]
    teamlead_user_ids = list(dict.fromkeys(teamlead_user_ids))
    if teamlead_user_ids:
        active_teamlead_ids = {_str(u.get("id")) for u in teams_repo.list_active_teamlead_users()}
        if any(x not in active_teamlead_ids for x in teamlead_user_ids):
            return {"ok": False, "error": "teamlead_user_not_available"}, 409
    if team_id:
        team = teams_repo.update_team(
            team_id,
            name,
            color,
            avatar,
            can_lead_manage,
            user_id,
            teamlead_user_id,
            teamlead_user_ids=teamlead_user_ids,
            can_lead_set_goal=can_lead_set_goal,
            can_lead_set_kpi=can_lead_set_kpi,
            can_lead_set_period=can_lead_set_period,
            photo_url=photo_url,
        )
        if not team:
            return {"ok": False, "error": "team_not_found"}, 404
    else:
        team = teams_repo.create_team(
            name,
            color,
            avatar,
            can_lead_manage,
            user_id,
            teamlead_user_id,
            teamlead_user_ids=teamlead_user_ids,
            can_lead_set_goal=can_lead_set_goal,
            can_lead_set_kpi=can_lead_set_kpi,
            can_lead_set_period=can_lead_set_period,
            photo_url=photo_url,
        )
        team_id = _str(team.get("id"))
    members = [str(x) for x in (data.get("operator_ids") or []) if x]
    operators_state = teams_repo.list_active_operators_for_team_builder()
    operators_by_id = {_str(o.get("id")): o for o in operators_state if o.get("id")}
    busy_members = []
    for operator_id in members:
        op = operators_by_id.get(operator_id) or {}
        current_team_id = _str(op.get("current_team_id"))
        if current_team_id and current_team_id != team_id:
            busy_members.append(operator_id)
    if busy_members:
        return {"ok": False, "error": "operator_not_available_for_team", "busy_operator_ids": busy_members}, 409
    roster_changes = _replace_team_members_with_roster_events(
        team_id,
        name,
        members,
        user_id,
        emit_roster=bool(existing_team),
    )
    teams_repo.ensure_goal_targets_for_members(team_id, members, user_id)
    goal_data = data.get("goal")
    if goal_data is not None:
        existing_goal = teams_repo.get_active_goal(team_id)
        goal_amount = _money(goal_data.get("goal_amount"))
        targets = goal_data.get("targets") or []
        total_targets = round(sum(_money(t.get("target_amount")) for t in targets), 2)
        if targets and total_targets != goal_amount:
            return {"ok": False, "error": "goal_distribution_mismatch", "distributed": total_targets, "goal_amount": goal_amount}, 400
        if goal_amount <= 0 and existing_goal and can_lead_set_goal:
            pass
        else:
            month_from, month_to = teams_repo.current_month_bounds()
            date_from = (goal_data.get("date_from") or "").strip()
            date_to = (goal_data.get("date_to") or "").strip()
            if can_lead_set_period and existing_goal:
                date_from = date_from or str(existing_goal.get("date_from") or month_from)
                date_to = date_to or str(existing_goal.get("date_to") or month_to)
            else:
                date_from = date_from or month_from
                date_to = date_to or month_to
            if not _valid_goal_period(date_from, date_to):
                return {"ok": False, "error": "goal_period_must_be_calendar_half_or_month"}, 400
            if not _validate_next_goal_period(team_id, date_from, date_to):
                return {
                    "ok": False,
                    "error": "goal_period_skips_previous_period",
                    "allowed_periods": sorted(_allowed_next_goal_periods(team_id)),
                }, 400
            goal = teams_repo.upsert_team_goal(team_id, goal_amount, 0, date_from, date_to, user_id)
            teams_repo.replace_goal_targets(_str(goal.get("id")), targets, user_id)
            if "kpi_targets" in goal_data:
                kpi_rows = _normalize_kpi_rows(goal_data.get("kpi_targets"), targets)
                teams_repo.replace_goal_kpi_targets(_str(goal.get("id")), kpi_rows, user_id)
    payload, status = teams_overview_payload(scope)
    payload["saved_team_id"] = team_id
    payload["roster_changes"] = roster_changes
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
    if not _valid_goal_period(date_from, date_to):
        return {"ok": False, "error": "goal_period_must_be_calendar_half_or_month"}, 400
    if not _validate_next_goal_period(team_id, date_from, date_to):
        return {
            "ok": False,
            "error": "goal_period_skips_previous_period",
            "allowed_periods": sorted(_allowed_next_goal_periods(team_id)),
        }, 400
    kpi_rows = _normalize_kpi_rows(data.get("kpi_targets"), targets)
    goal = teams_repo.upsert_team_goal(team_id, goal_amount, 0, date_from, date_to, user_id)
    teams_repo.replace_goal_targets(_str(goal.get("id")), targets, user_id)
    teams_repo.replace_goal_kpi_targets(_str(goal.get("id")), kpi_rows, user_id)
    return teams_overview_payload(scope)


def close_team_goal_payload(team_id: str, scope, user_id: str):
    if not _can_edit_team(scope, team_id):
        return {"ok": False, "error": "forbidden"}, 403
    team = teams_repo.get_team(team_id)
    if not team:
        return {"ok": False, "error": "team_not_found"}, 404
    goal = teams_repo.get_active_goal(team_id)
    if not goal:
        return {"ok": False, "error": "no_active_goal"}, 400

    date_from = str(goal.get("date_from") or "")
    date_to = str(goal.get("date_to") or "")
    try:
        dt_to = datetime.strptime(date_to, "%Y-%m-%d").date()
    except Exception:
        return {"ok": False, "error": "invalid_goal_dates"}, 500

    metrics_rows = teams_repo.list_team_period_metrics([team_id], date_from, date_to)
    metric = metrics_rows[0] if metrics_rows else {}
    standard_amount = _money(metric.get("standard_amount"))
    alt_amount = _money(metric.get("alt_amount"))
    kpi_count = int(metric.get("kpi_count") or 0)
    total_amount = _money(standard_amount + alt_amount)
    goal_amount = _money(goal.get("goal_amount"))
    goal_pct = round(total_amount / goal_amount * 100) if goal_amount > 0 else 0

    now_d = datetime.now(timezone.utc).date()
    reached = goal_amount > 0 and total_amount >= goal_amount
    expired = now_d > dt_to
    if not (reached or expired):
        return {"ok": False, "error": "goal_not_reached_and_not_expired"}, 400

    members = teams_repo.list_team_members([team_id])
    operator_ids = [_str(m.get("operator_id")) for m in members if m.get("operator_id")]
    operator_metrics_rows = teams_repo.list_operator_period_metrics(operator_ids, date_from, date_to)
    operator_metrics = {_str(r.get("operator_id")): r for r in operator_metrics_rows}
    targets_rows = teams_repo.list_goal_targets([_str(goal.get("id"))]) if goal.get("id") else []
    kpi_target_rows = teams_repo.list_goal_kpi_targets([_str(goal.get("id"))]) if goal.get("id") else []
    kpi_target_map = _build_kpi_target_map(kpi_target_rows)
    kpi_done_rows = teams_repo.list_operator_kpi_fact(operator_ids, date_from, date_to)
    kpi_done_map = _build_kpi_done_map(kpi_done_rows)
    target_by_operator = {_str(t.get("operator_id")): t for t in targets_rows}
    kpi_target_total = sum(sum(int(v or 0) for v in per_op.values()) for per_op in kpi_target_map.values())
    operator_snapshot = []
    for member in members:
        operator_id = _str(member.get("operator_id"))
        target_row = target_by_operator.get(operator_id) or {}
        metric_row = operator_metrics.get(operator_id) or {}
        operator_snapshot.append(
            {
                "operator_id": operator_id,
                "telegram_id": member.get("telegram_id"),
                "name": member.get("display_name") or member.get("telegram_username") or "Operator",
                "target_amount": _money(target_row.get("target_amount")),
                "total_amount": _money(metric_row.get("standard_amount")) + _money(metric_row.get("alt_amount")),
                "pct": (
                    round((_money(metric_row.get("standard_amount")) + _money(metric_row.get("alt_amount")))
                          / _money(target_row.get("target_amount")) * 100)
                    if _money(target_row.get("target_amount")) > 0 else 0
                ),
                "status": (
                    "overperformed"
                    if _money(target_row.get("target_amount")) > 0
                    and (_money(metric_row.get("standard_amount")) + _money(metric_row.get("alt_amount")))
                        > _money(target_row.get("target_amount"))
                    else "completed"
                    if _money(target_row.get("target_amount")) > 0
                    and (_money(metric_row.get("standard_amount")) + _money(metric_row.get("alt_amount")))
                        >= _money(target_row.get("target_amount"))
                    else "underperformed"
                    if _money(target_row.get("target_amount")) > 0 else "no_target"
                ),
                "target_kpi": int(sum((kpi_target_map.get(operator_id) or {}).values()) or 0),
                "kpi_target_total": int(sum((kpi_target_map.get(operator_id) or {}).values()) or 0),
                "kpi_targets_by_subtype": kpi_target_map.get(operator_id) or {},
                "kpi_done_by_subtype": kpi_done_map.get(operator_id) or {},
                "kpi_done_total": int(sum((kpi_done_map.get(operator_id) or {}).values()) or 0),
                "standard_amount": _money(metric_row.get("standard_amount")),
                "alt_amount": _money(metric_row.get("alt_amount")),
                "kpi_count": int(metric_row.get("kpi_count") or 0),
            }
        )

    close_payload = {
        "closed_at": datetime.now(timezone.utc).isoformat(),
        "closed_by_user_id": _str(user_id),
        "close_reason": "reached" if reached else "expired",
        "snapshot": {
            "schema_version": 1,
            "team_id": _str(team.get("id")),
            "team_name": team.get("name") or "",
            "goal_id": _str(goal.get("id")),
            "goal_amount": goal_amount,
            "kpi_goal": int(kpi_target_total),
            "date_from": date_from,
            "date_to": date_to,
            "team_total": total_amount,
            "goal_percent": goal_pct,
            "standard_amount": standard_amount,
            "alt_amount": alt_amount,
            "kpi_count": kpi_count,
            "operators": operator_snapshot,
        },
    }
    closed = teams_repo.close_team_goal(_str(goal.get("id")), json.dumps(close_payload), user_id)
    if not closed:
        return {"ok": False, "error": "goal_not_active"}, 409
    payload, status = teams_overview_payload(scope)
    payload["closed_team_goal_id"] = _str(closed.get("id"))
    payload["closed_reason"] = close_payload["close_reason"]
    payload["next_goal_periods"] = [list(period) for period in sorted(_allowed_next_goal_periods(team_id))]
    return payload, status


def team_goal_history_payload(team_id: str, scope):
    team = teams_repo.get_team_any_status(team_id)
    if not team:
        return {"ok": False, "error": "team_not_found"}, 404
    visible_ids = {str(x) for x in (getattr(scope, "visible_team_ids", ()) or ())}
    if not _is_owner(scope) and str(team_id) not in visible_ids:
        return {"ok": False, "error": "forbidden"}, 403
    rows = teams_repo.list_closed_team_goals(team_id, limit=100)
    return {
        "ok": True,
        "team_id": str(team_id),
        "team_name": team.get("name") or "",
        "items": [_team_goal_history_item(row) for row in rows],
        "next_goal_periods": [list(period) for period in sorted(_allowed_next_goal_periods(team_id))],
    }, 200


def team_roster_events_payload(scope):
    if not (_is_owner(scope) or getattr(scope, "can_view_all_teams", False)):
        return {"ok": False, "error": "forbidden"}, 403
    rows = teams_repo.list_team_roster_events()
    items = []
    for row in rows:
        payload = _payload_json_dict(row.get("payload_json"))
        event_type = str(row.get("event_type") or "")
        team_name = row.get("team_name") or payload.get("team_name") or ""
        operator_name = row.get("operator_name") or payload.get("operator_name") or "Оператор"
        actor_name = row.get("actor_name") or payload.get("actor_name") or ""
        if event_type == "member_removed":
            title = f"Оператор {operator_name} исключён из команды {team_name}"
            subtitle = (
                f"Участие {int(payload.get('participation_days') or 0)} дн. "
                f"Вложено {_money(payload.get('deposited_amount'))}, "
                f"заработано {_money(payload.get('earned_amount'))}"
            )
        else:
            title = f"Оператор {operator_name} добавлен в команду {team_name}"
            subtitle = ""
        items.append(
            {
                "id": _str(row.get("id")),
                "event_type": event_type,
                "team_id": _str(row.get("team_id")),
                "team_name": team_name,
                "team_color": row.get("team_color") or "#2563eb",
                "operator_id": _str(row.get("operator_id")),
                "operator_name": operator_name,
                "actor_name": actor_name,
                "title": title,
                "subtitle": subtitle,
                "created_at": str(row.get("created_at") or ""),
                "payload_json": payload,
            }
        )
    return {"ok": True, "items": items}, 200


def reorder_teams_payload(data: dict, scope, user_id: str):
    del user_id
    ordered_ids = [_str(x) for x in (data.get("team_ids") or []) if _str(x)]
    if len(ordered_ids) < 2:
        return {"ok": False, "error": "min_two_teams"}, 400
    if len(ordered_ids) != len(set(ordered_ids)):
        return {"ok": False, "error": "duplicate_team_ids"}, 400

    all_teams = teams_repo.list_active_teams()
    all_ids = [_str(t.get("id")) for t in all_teams if t.get("id")]
    if not all_ids:
        return {"ok": False, "error": "no_teams"}, 404

    if _is_owner(scope) or bool(getattr(scope, "can_view_all_teams", False)):
        if set(ordered_ids) != set(all_ids):
            return {"ok": False, "error": "invalid_team_set"}, 400
        final_order = ordered_ids
    else:
        editable = _editable_team_id_set(scope)
        if not editable:
            return {"ok": False, "error": "forbidden"}, 403
        if set(ordered_ids) != editable:
            return {"ok": False, "error": "invalid_team_set"}, 400
        queue = list(ordered_ids)
        final_order = []
        for team_id in all_ids:
            if team_id in editable:
                if not queue:
                    return {"ok": False, "error": "invalid_team_set"}, 400
                final_order.append(queue.pop(0))
            else:
                final_order.append(team_id)

    teams_repo.update_teams_sort_order(final_order)
    payload, status = teams_overview_payload(scope)
    payload["reordered"] = True
    return payload, status


def team_archive_payload(scope):
    if not (_is_owner(scope) or getattr(scope, "can_view_all_teams", False)):
        return {"ok": False, "error": "forbidden"}, 403
    rows = teams_repo.list_team_journal()
    items = [
        {
            "id": _str(row.get("id")),
            "source_team_id": _str(row.get("source_team_id")),
            "team_name": row.get("team_name") or "",
            "team_color": row.get("team_color") or "#2563eb",
            "team_avatar": row.get("team_avatar") or "",
            "created_at": str(row.get("created_at") or ""),
            "closed_at": str(row.get("closed_at") or ""),
            "lifetime_days": int(row.get("lifetime_days") or 0),
            "standard_amount": _money(row.get("standard_amount")),
            "alt_amount": _money(row.get("alt_amount")),
            "kpi_count": int(row.get("kpi_count") or 0),
            "total_amount": _money(row.get("total_amount")),
            "goals_on_time": int(row.get("goals_on_time") or 0),
            "goals_expired": int(row.get("goals_expired") or 0),
            "payload_json": _payload_json_dict(row.get("payload_json")),
            "operators": _archive_operators_snapshot(
                _str(row.get("source_team_id")),
                row.get("payload_json"),
                row.get("closed_at"),
            ),
        }
        for row in rows
    ]
    return {"ok": True, "items": items}, 200


def disband_team_payload(team_id: str, data: dict, scope, user_id: str):
    if not _is_owner(scope):
        return {"ok": False, "error": "forbidden"}, 403
    team = teams_repo.get_team(team_id)
    if not team:
        return {"ok": False, "error": "team_not_found"}, 404
    payload_json = team.get("payload_json") or {}
    token = str(data.get("confirm_token") or "").strip()
    expected = str(payload_json.get("disband_confirm_token") or "").strip()
    if not token or token != expected:
        next_token = str(uuid4())
        teams_repo.update_team_payload(
            team_id,
            {
                "disband_confirm_token": next_token,
                "disband_confirm_token_created_at": datetime.now(timezone.utc).isoformat(),
            },
        )
        return {
            "ok": False,
            "error": "confirm_required",
            "confirm_token": next_token,
            "team_id": team_id,
            "team_name": team.get("name") or "",
        }, 409

    active_goal = teams_repo.get_active_goal(team_id)
    if active_goal:
        close_payload = {
            "closed_at": datetime.now(timezone.utc).isoformat(),
            "closed_by_user_id": _str(user_id),
            "close_reason": "team_disbanded",
            "snapshot": {
                "team_id": _str(team.get("id")),
                "team_name": team.get("name") or "",
                "goal_id": _str(active_goal.get("id")),
                "goal_amount": _money(active_goal.get("goal_amount")),
                "kpi_goal": int(active_goal.get("kpi_goal") or 0),
                "date_from": str(active_goal.get("date_from") or ""),
                "date_to": str(active_goal.get("date_to") or ""),
            },
        }
        teams_repo.close_team_goal(_str(active_goal.get("id")), json.dumps(close_payload), user_id)

    team_goals = teams_repo.list_team_goals(team_id)
    goals_on_time = 0
    goals_expired = 0
    for row in team_goals:
        if str(row.get("status") or "") != "closed":
            continue
        reason = str((row.get("payload_json") or {}).get("close_reason") or "")
        if reason == "reached":
            goals_on_time += 1
        elif reason == "expired":
            goals_expired += 1

    totals = teams_repo.team_income_totals(team_id) or {}
    standard_amount = _money(totals.get("standard_amount"))
    alt_amount = _money(totals.get("alt_amount"))
    kpi_count = int(totals.get("kpi_count") or 0)
    total_amount = _money(standard_amount + alt_amount)
    created_at = team.get("created_at")
    closed_at = datetime.now(timezone.utc)
    lifetime_days = 0
    if isinstance(created_at, datetime):
        lifetime_days = max(0, (closed_at.date() - created_at.date()).days)

    members = teams_repo.list_team_members([team_id])
    operators_snapshot = [
        _archive_operator_row(member)
        for member in members
        if member.get("operator_id")
    ]

    archive = teams_repo.insert_team_journal_entry(
        {
            "source_team_id": team_id,
            "team_name": team.get("name") or "",
            "team_color": team.get("color") or "#2563eb",
            "team_avatar": team.get("avatar") or "",
            "created_at": created_at,
            "closed_at": closed_at,
            "lifetime_days": lifetime_days,
            "standard_amount": standard_amount,
            "alt_amount": alt_amount,
            "kpi_count": kpi_count,
            "total_amount": total_amount,
            "goals_on_time": goals_on_time,
            "goals_expired": goals_expired,
            "payload_json": {
                "disbanded_by_user_id": _str(user_id),
                "operators": operators_snapshot,
            },
        }
    )
    teams_repo.disband_team(team_id)
    teams_repo.update_team_payload(team_id, {"disband_confirm_token": None, "disband_confirm_token_created_at": None})
    payload, status = teams_overview_payload(scope)
    payload["disbanded_team_id"] = team_id
    payload["archive_item_id"] = _str((archive or {}).get("id"))
    return payload, status
