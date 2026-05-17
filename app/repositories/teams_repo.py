from __future__ import annotations

import json
from datetime import date

from app.db.pg import pg_exec, pg_fetch, pg_one


def list_active_teams():
    return pg_fetch(
        """SELECT *
           FROM miniapp_teams
           WHERE is_active=true
           ORDER BY sort_order, name"""
    )


def get_team(team_id: str):
    return pg_one("SELECT * FROM miniapp_teams WHERE id=%s AND is_active=true", (team_id,))


def list_team_members(team_ids: list[str] | tuple[str, ...] | None = None):
    params = ()
    where = "tm.is_active=true AND tm.left_at IS NULL"
    if team_ids:
        where += " AND tm.team_id = ANY(%s::uuid[])"
        params = ([str(x) for x in team_ids],)
    return pg_fetch(
        f"""SELECT tm.team_id, tm.operator_id, tm.role, tm.is_primary, tm.payload_json,
                  o.display_name, o.telegram_username, o.salary_percent, o.is_active,
                  u.telegram_id, u.photo_url
           FROM miniapp_team_members tm
           JOIN operators o ON o.id=tm.operator_id
           LEFT JOIN app_users u ON u.id=o.user_id
           WHERE {where}
           ORDER BY tm.role DESC, o.display_name""",
        params,
    )


def list_active_operators_for_team_builder():
    return pg_fetch(
        """SELECT o.id, o.display_name, o.telegram_username, o.salary_percent, o.is_active,
                  u.telegram_id, u.photo_url,
                  tm.team_id AS current_team_id,
                  t.name AS current_team_name,
                  t.color AS current_team_color
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_members tm
             ON tm.operator_id=o.id
            AND tm.is_active=true
            AND tm.left_at IS NULL
            AND tm.is_primary=true
           LEFT JOIN miniapp_teams t ON t.id=tm.team_id
           WHERE o.is_active=true
           ORDER BY o.display_name"""
    )


def list_active_teamlead_users():
    return pg_fetch(
        """SELECT u.id, u.telegram_id, u.display_name, u.username, u.photo_url, u.avatar_color
           FROM app_users u
           WHERE u.role='admin'
             AND COALESCE(u.status, 'active')='active'
           ORDER BY u.display_name, u.username"""
    )


def list_team_ids_for_teamlead_user(user_id: str):
    rows = pg_fetch(
        """SELECT id
           FROM miniapp_teams
           WHERE is_active=true
             AND payload_json->>'teamlead_user_id'=%s
           ORDER BY sort_order, name""",
        (str(user_id),),
    )
    return tuple(str(r["id"]) for r in rows if r.get("id"))


def get_active_goal(team_id: str):
    return pg_one(
        """SELECT *
           FROM miniapp_team_goals
           WHERE team_id=%s AND status='active'
           ORDER BY updated_at DESC
           LIMIT 1""",
        (team_id,),
    )


def list_active_goals(team_ids: list[str] | tuple[str, ...] | None = None):
    params = ()
    where = "g.status='active'"
    if team_ids:
        where += " AND g.team_id = ANY(%s::uuid[])"
        params = ([str(x) for x in team_ids],)
    return pg_fetch(
        f"""SELECT g.*
            FROM miniapp_team_goals g
            WHERE {where}""",
        params,
    )


def list_goal_targets(goal_ids: list[str] | tuple[str, ...] | None = None):
    if not goal_ids:
        return []
    return pg_fetch(
        """SELECT *
           FROM miniapp_team_goal_targets
           WHERE goal_id = ANY(%s::uuid[])""",
        ([str(x) for x in goal_ids],),
    )


def list_team_period_metrics(team_ids: list[str] | tuple[str, ...], date_from: str, date_to: str):
    if not team_ids:
        return []
    return pg_fetch(
        """SELECT tm.team_id,
                  COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END),0) AS standard_amount,
                  COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END),0) AS alt_amount,
                  COUNT(*) FILTER (WHERE ie.entry_type='kpi') AS kpi_count
           FROM miniapp_team_members tm
           LEFT JOIN income_entries ie
             ON ie.operator_id=tm.operator_id
            AND ie.status='approved'
            AND ie.occurred_at::date BETWEEN %s::date AND %s::date
           WHERE tm.team_id = ANY(%s::uuid[])
             AND tm.is_active=true
             AND tm.left_at IS NULL
           GROUP BY tm.team_id""",
        (date_from, date_to, [str(x) for x in team_ids]),
    )


def list_operator_period_metrics(operator_ids: list[str] | tuple[str, ...], date_from: str, date_to: str):
    if not operator_ids:
        return []
    return pg_fetch(
        """SELECT operator_id,
                  COALESCE(SUM(CASE WHEN entry_type='standard' THEN amount ELSE 0 END),0) AS standard_amount,
                  COALESCE(SUM(CASE WHEN entry_type='alt' THEN amount ELSE 0 END),0) AS alt_amount,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE operator_id = ANY(%s::uuid[])
             AND status='approved'
             AND occurred_at::date BETWEEN %s::date AND %s::date
           GROUP BY operator_id""",
        ([str(x) for x in operator_ids], date_from, date_to),
    )


def create_team(name: str, color: str, avatar: str, can_lead_manage: bool, owner_user_id: str, teamlead_user_id: str | None = None):
    payload = json.dumps({"can_lead_manage_members": bool(can_lead_manage), "teamlead_user_id": str(teamlead_user_id or "")})
    return pg_exec(
        """INSERT INTO miniapp_teams (name, color, avatar, owner_user_id, payload_json)
           VALUES (%s, %s, %s, %s, %s::jsonb)
           RETURNING *""",
        (name, color, avatar, owner_user_id, payload),
    )


def update_team(team_id: str, name: str, color: str, avatar: str, can_lead_manage: bool, user_id: str, teamlead_user_id: str | None = None):
    payload = json.dumps({"can_lead_manage_members": bool(can_lead_manage), "teamlead_user_id": str(teamlead_user_id or "")})
    return pg_exec(
        """UPDATE miniapp_teams
           SET name=%s, color=%s, avatar=%s, payload_json=payload_json || %s::jsonb,
               owner_user_id=COALESCE(owner_user_id, %s), updated_at=now()
           WHERE id=%s AND is_active=true
           RETURNING *""",
        (name, color, avatar, payload, user_id, team_id),
    )


def replace_team_members(team_id: str, operator_ids: list[str]):
    pg_exec(
        """UPDATE miniapp_team_members
           SET is_active=false, left_at=now(), is_primary=false, updated_at=now()
           WHERE team_id=%s AND is_active=true""",
        (team_id,),
    )
    seen = set()
    ordered = []
    ordered.extend(str(x) for x in operator_ids or [])
    for operator_id in ordered:
        if operator_id in seen:
            continue
        seen.add(operator_id)
        role = "operator"
        pg_exec(
            """UPDATE miniapp_team_members
               SET is_active=false, left_at=now(), is_primary=false, updated_at=now()
               WHERE operator_id=%s
                 AND team_id<>%s
                 AND is_active=true
                 AND is_primary=true""",
            (operator_id, team_id),
        )
        pg_exec(
            """INSERT INTO miniapp_team_members (team_id, operator_id, role, is_primary, is_active, left_at)
               VALUES (%s, %s, %s, true, true, NULL)
               ON CONFLICT (team_id, operator_id) DO UPDATE
                 SET role=EXCLUDED.role,
                     is_primary=true,
                     is_active=true,
                     left_at=NULL,
                     updated_at=now()""",
            (team_id, operator_id, role),
        )


def upsert_team_goal(team_id: str, goal_amount: float, kpi_goal: int, date_from: str, date_to: str, user_id: str):
    row = pg_one("SELECT id FROM miniapp_team_goals WHERE team_id=%s AND status='active'", (team_id,))
    if row:
        return pg_exec(
            """UPDATE miniapp_team_goals
               SET goal_amount=%s, kpi_goal=%s, date_from=%s, date_to=%s,
                   updated_by_user_id=%s, updated_at=now()
               WHERE id=%s
               RETURNING *""",
            (goal_amount, kpi_goal, date_from, date_to, user_id, row["id"]),
        )
    return pg_exec(
        """INSERT INTO miniapp_team_goals
           (team_id, goal_amount, kpi_goal, date_from, date_to, created_by_user_id, updated_by_user_id)
           VALUES (%s, %s, %s, %s, %s, %s, %s)
           RETURNING *""",
        (team_id, goal_amount, kpi_goal, date_from, date_to, user_id, user_id),
    )


def replace_goal_targets(goal_id: str, targets: list[dict], user_id: str):
    pg_exec("DELETE FROM miniapp_team_goal_targets WHERE goal_id=%s", (goal_id,))
    for item in targets or []:
        pg_exec(
            """INSERT INTO miniapp_team_goal_targets
               (goal_id, operator_id, target_amount, target_kpi, updated_by_user_id)
               VALUES (%s, %s, %s, %s, %s)""",
            (
                goal_id,
                item["operator_id"],
                float(item.get("target_amount") or 0),
                int(item.get("target_kpi") or 0),
                user_id,
            ),
        )


def current_month_bounds():
    today = date.today()
    first = today.replace(day=1)
    if today.month == 12:
        next_first = today.replace(year=today.year + 1, month=1, day=1)
    else:
        next_first = today.replace(month=today.month + 1, day=1)
    last = date.fromordinal(next_first.toordinal() - 1)
    return first.isoformat(), last.isoformat()
