from __future__ import annotations

import json
from datetime import date

from app.db.date_range import inclusive_date_range_bounds, occurred_at_range_clause
from app.db.pg import pg_exec, pg_fetch, pg_one


def list_active_teams():
    return pg_fetch(
        """SELECT *
           FROM miniapp_teams
           WHERE is_active=true
           ORDER BY sort_order, name"""
    )


def update_teams_sort_order(team_ids: list[str]):
    for idx, team_id in enumerate(team_ids or []):
        if not team_id:
            continue
        pg_exec(
            "UPDATE miniapp_teams SET sort_order=%s, updated_at=now() WHERE id=%s AND is_active=true",
            ((idx + 1) * 10, str(team_id)),
        )


def get_team(team_id: str):
    return pg_one("SELECT * FROM miniapp_teams WHERE id=%s AND is_active=true", (team_id,))


def get_team_any_status(team_id: str):
    return pg_one("SELECT * FROM miniapp_teams WHERE id=%s", (team_id,))


def list_team_members(team_ids: list[str] | tuple[str, ...] | None = None):
    params = ()
    where = "tm.is_active=true AND tm.left_at IS NULL AND o.is_active=true"
    if team_ids:
        where += " AND tm.team_id = ANY(%s::uuid[])"
        params = ([str(x) for x in team_ids],)
    return pg_fetch(
        f"""SELECT tm.team_id, tm.operator_id, tm.role, tm.is_primary, tm.payload_json,
                  o.display_name, o.telegram_username, o.salary_percent, o.is_active, o.avatar_color,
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
                  CASE WHEN t.id IS NOT NULL THEN tm.team_id END AS current_team_id,
                  COALESCE(t.name, '') AS current_team_name,
                  COALESCE(t.color, '') AS current_team_color
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_members tm
             ON tm.operator_id=o.id
            AND tm.is_active=true
            AND tm.left_at IS NULL
            AND tm.is_primary=true
           LEFT JOIN miniapp_teams t
             ON t.id=tm.team_id
            AND t.is_active=true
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
             AND (payload_json->>'teamlead_user_id'=%s
                  OR COALESCE(payload_json->'teamlead_user_ids', '[]'::jsonb) ? %s)
           ORDER BY sort_order, name""",
        (str(user_id), str(user_id)),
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


def get_latest_goal(team_id: str):
    return pg_one(
        """SELECT id, status, date_from, date_to, goal_amount, updated_at
           FROM miniapp_team_goals
           WHERE team_id=%s
           ORDER BY date_to DESC, updated_at DESC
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


def list_goal_kpi_targets(goal_ids: list[str] | tuple[str, ...] | None = None):
    if not goal_ids:
        return []
    return pg_fetch(
        """SELECT goal_id, operator_id, subtype, target_count
           FROM miniapp_team_goal_kpi_targets
           WHERE goal_id = ANY(%s::uuid[])""",
        ([str(x) for x in goal_ids],),
    )


def list_team_period_metrics(team_ids: list[str] | tuple[str, ...], date_from: str, date_to: str):
    if not team_ids:
        return []
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("ie.occurred_at")
    return pg_fetch(
        f"""SELECT tm.team_id,
                  COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END),0) AS standard_amount,
                  COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END),0) AS alt_amount,
                  COUNT(*) FILTER (WHERE ie.entry_type='kpi') AS kpi_count
           FROM miniapp_team_members tm
           LEFT JOIN income_entries ie
             ON ie.operator_id=tm.operator_id
            AND ie.status='approved'
            AND ie.occurred_at >= tm.joined_at
            AND (tm.left_at IS NULL OR ie.occurred_at <= tm.left_at)
            AND {clause}
           WHERE tm.team_id = ANY(%s::uuid[])
           GROUP BY tm.team_id""",
        (start_ts, end_ts, [str(x) for x in team_ids]),
    )


def list_all_team_period_metrics(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("ie.occurred_at")
    return pg_fetch(
        f"""SELECT tm.team_id,
                  COALESCE(t.name, '') AS team_name,
                  COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END),0) AS standard_amount,
                  COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END),0) AS alt_amount,
                  COUNT(*) FILTER (WHERE ie.entry_type='kpi') AS kpi_count
           FROM miniapp_team_members tm
           JOIN miniapp_teams t ON t.id=tm.team_id
           JOIN income_entries ie
             ON ie.operator_id=tm.operator_id
            AND ie.status='approved'
            AND ie.occurred_at >= tm.joined_at
            AND (tm.left_at IS NULL OR ie.occurred_at <= tm.left_at)
            AND {clause}
           GROUP BY tm.team_id, t.name
           HAVING COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') THEN ie.amount ELSE 0 END),0) > 0
           ORDER BY t.name""",
        (start_ts, end_ts),
    )


def list_team_daily_totals(team_ids: list[str] | tuple[str, ...], date_from: str, date_to: str):
    if not team_ids:
        return []
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("ie.occurred_at")
    return pg_fetch(
        f"""SELECT tm.team_id,
                   ie.occurred_at::date AS d,
                   COALESCE(SUM(ie.amount), 0) AS total
            FROM miniapp_team_members tm
            JOIN income_entries ie
              ON ie.operator_id=tm.operator_id
             AND ie.status='approved'
             AND ie.entry_type IN ('standard', 'alt')
             AND ie.occurred_at >= tm.joined_at
             AND (tm.left_at IS NULL OR ie.occurred_at <= tm.left_at)
             AND {clause}
            WHERE tm.team_id = ANY(%s::uuid[])
            GROUP BY tm.team_id, ie.occurred_at::date
            ORDER BY tm.team_id, ie.occurred_at::date""",
        (start_ts, end_ts, [str(x) for x in team_ids]),
    )


def list_operator_period_metrics(operator_ids: list[str] | tuple[str, ...], date_from: str, date_to: str):
    if not operator_ids:
        return []
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_fetch(
        f"""SELECT operator_id,
                  COALESCE(SUM(CASE WHEN entry_type='standard' THEN amount ELSE 0 END),0) AS standard_amount,
                  COALESCE(SUM(CASE WHEN entry_type='alt' THEN amount ELSE 0 END),0) AS alt_amount,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE operator_id = ANY(%s::uuid[])
             AND status='approved'
             AND {clause}
           GROUP BY operator_id""",
        ([str(x) for x in operator_ids], start_ts, end_ts),
    )


def team_lead_ids(payload) -> list[str]:
    """Teamleads of a team (several are allowed). ``teamlead_user_ids`` is the list; ``teamlead_user_id``
    keeps the first one, so code that knows only one teamlead keeps working."""
    if not isinstance(payload, dict):
        return []
    out: list[str] = []
    raw = payload.get("teamlead_user_ids")
    for x in (raw if isinstance(raw, list) else []):
        x = str(x or "").strip()
        if x and x not in out:
            out.append(x)
    first = str(payload.get("teamlead_user_id") or "").strip()
    if first and first not in out:
        out.insert(0, first)
    return out


def lead_match_sql(team_alias: str, user_id_sql: str) -> str:
    """SQL condition: the user (SQL text expression) is one of the teamleads of the team."""
    p = f"{team_alias}.payload_json"
    return (f"({p}->>'teamlead_user_id' = {user_id_sql} "
            f"OR COALESCE({p}->'teamlead_user_ids', '[]'::jsonb) ? {user_id_sql})")


def set_team_lead(team_id: str, user_id: str, on: bool) -> bool:
    """Add (on) or remove one teamlead of a team; the other teamleads stay. True if the team changed."""
    row = pg_one("SELECT payload_json FROM miniapp_teams WHERE id::text=%s", (str(team_id),))
    if not row:
        return False
    uid = str(user_id or "").strip()
    leads = team_lead_ids(row.get("payload_json") or {})
    if not uid or (uid in leads) == bool(on):
        return False
    leads = [*leads, uid] if on else [x for x in leads if x != uid]
    pg_exec(
        """UPDATE miniapp_teams SET payload_json = COALESCE(payload_json,'{}'::jsonb) || %s::jsonb, updated_at=now()
           WHERE id::text=%s""",
        (json.dumps({"teamlead_user_id": leads[0] if leads else "", "teamlead_user_ids": leads}), str(team_id)),
    )
    return True


def remove_lead_from_all_teams(user_id: str) -> list[str]:
    """A user who stops being a teamlead leaves every team's teamlead list. Returns the changed team ids."""
    rows = pg_fetch(
        """SELECT id::text AS id FROM miniapp_teams
           WHERE payload_json->>'teamlead_user_id'=%s OR COALESCE(payload_json->'teamlead_user_ids','[]'::jsonb) ? %s""",
        (str(user_id), str(user_id)),
    ) or []
    return [r["id"] for r in rows if set_team_lead(r["id"], user_id, False)]


def _clean_lead_ids(teamlead_user_id: str | None, teamlead_user_ids=None) -> list[str]:
    out: list[str] = []
    for x in [teamlead_user_id, *(teamlead_user_ids or [])]:
        x = str(x or "").strip()
        if x and x not in out:
            out.append(x)
    return out


def _team_payload_dict(
    can_lead_manage: bool,
    teamlead_user_id: str | None,
    *,
    teamlead_user_ids=None,
    can_lead_set_goal: bool = True,
    can_lead_set_kpi: bool = True,
    can_lead_set_period: bool = True,
    photo_url: str = "",
):
    lead_ids = _clean_lead_ids(teamlead_user_id, teamlead_user_ids)
    data = {
        "can_lead_manage_members": bool(can_lead_manage),
        "teamlead_user_id": lead_ids[0] if lead_ids else "",
        "teamlead_user_ids": lead_ids,
        "can_lead_set_goal": bool(can_lead_set_goal),
        "can_lead_set_kpi": bool(can_lead_set_kpi),
        "can_lead_set_period": bool(can_lead_set_period),
    }
    if photo_url:
        data["photo_url"] = str(photo_url)[:400000]
    return data


def create_team(
    name: str,
    color: str,
    avatar: str,
    can_lead_manage: bool,
    owner_user_id: str,
    teamlead_user_id: str | None = None,
    *,
    teamlead_user_ids=None,
    can_lead_set_goal: bool = True,
    can_lead_set_kpi: bool = True,
    can_lead_set_period: bool = True,
    photo_url: str = "",
):
    payload = json.dumps(
        _team_payload_dict(
            can_lead_manage,
            teamlead_user_id,
            teamlead_user_ids=teamlead_user_ids,
            can_lead_set_goal=can_lead_set_goal,
            can_lead_set_kpi=can_lead_set_kpi,
            can_lead_set_period=can_lead_set_period,
            photo_url=photo_url,
        )
    )
    return pg_exec(
        """INSERT INTO miniapp_teams (name, color, avatar, owner_user_id, payload_json)
           VALUES (%s, %s, %s, %s, %s::jsonb)
           RETURNING *""",
        (name, color, avatar, owner_user_id, payload),
    )


def update_team(
    team_id: str,
    name: str,
    color: str,
    avatar: str,
    can_lead_manage: bool,
    user_id: str,
    teamlead_user_id: str | None = None,
    *,
    teamlead_user_ids=None,
    can_lead_set_goal: bool = True,
    can_lead_set_kpi: bool = True,
    can_lead_set_period: bool = True,
    photo_url: str | None = None,
):
    existing = pg_one("SELECT payload_json FROM miniapp_teams WHERE id=%s", (team_id,)) or {}
    base = existing.get("payload_json") or {}
    if not isinstance(base, dict):
        base = {}
    patch = _team_payload_dict(
        can_lead_manage,
        teamlead_user_id,
        teamlead_user_ids=teamlead_user_ids,
        can_lead_set_goal=can_lead_set_goal,
        can_lead_set_kpi=can_lead_set_kpi,
        can_lead_set_period=can_lead_set_period,
        photo_url=photo_url if photo_url is not None else str(base.get("photo_url") or ""),
    )
    if photo_url is None and base.get("photo_url"):
        patch["photo_url"] = base.get("photo_url")
    elif photo_url is not None and not str(photo_url).strip():
        patch["photo_url"] = ""
    payload = json.dumps(patch)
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


def ensure_goal_targets_for_members(team_id: str, operator_ids: list[str], user_id: str):
    """Ensure every team member has a goal-target row when team has an active goal."""
    goal = get_active_goal(team_id)
    if not goal or not goal.get("id"):
        return
    goal_id = str(goal["id"])
    existing_rows = list_goal_targets([goal_id])
    existing_ids = {str(r.get("operator_id")) for r in existing_rows if r.get("operator_id")}
    for operator_id in operator_ids or []:
        op_id = str(operator_id)
        if not op_id or op_id in existing_ids:
            continue
        pg_exec(
            """INSERT INTO miniapp_team_goal_targets
               (goal_id, operator_id, target_amount, target_kpi, updated_by_user_id)
               VALUES (%s, %s, 0, 0, %s)
               ON CONFLICT (goal_id, operator_id) DO NOTHING""",
            (goal_id, op_id, user_id),
        )


def get_operator_active_goal_state(operator_id: str, exclude_entry_id: str | None = None) -> dict:
    """Per-team goal progress for milestone/payroll helpers (replaces legacy goal_id=1)."""
    exclude = (exclude_entry_id or "").strip() or None
    row = pg_one(
        """SELECT g.id AS goal_id,
                  g.date_from,
                  g.date_to,
                  COALESCE(t.target_amount, 0) AS target_amount,
                  COALESCE(SUM(ie.amount), 0) AS period_total
           FROM miniapp_team_members tm
           JOIN miniapp_team_goals g
             ON g.team_id = tm.team_id
            AND g.status = 'active'
           LEFT JOIN miniapp_team_goal_targets t
             ON t.goal_id = g.id
            AND t.operator_id = tm.operator_id
           LEFT JOIN income_entries ie
             ON ie.operator_id = tm.operator_id
            AND ie.status = 'approved'
            AND ie.entry_type IN ('standard', 'alt')
            AND ie.occurred_at >= g.date_from
            AND ie.occurred_at < (g.date_to + INTERVAL '1 day')
            AND (%s IS NULL OR ie.id::text <> %s)
           WHERE tm.operator_id = %s
             AND tm.is_active = true
             AND tm.is_primary = true
             AND tm.left_at IS NULL
           GROUP BY g.id, g.date_from, g.date_to, t.target_amount
           LIMIT 1""",
        (exclude, exclude, operator_id),
    ) or {}
    return {
        "target_amount": float(row.get("target_amount") or 0),
        "period_total": float(row.get("period_total") or 0),
        "date_from": row.get("date_from"),
        "date_to": row.get("date_to"),
        "goal_id": str(row.get("goal_id") or ""),
    }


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


def replace_goal_kpi_targets(goal_id: str, rows: list[dict], user_id: str):
    pg_exec("DELETE FROM miniapp_team_goal_kpi_targets WHERE goal_id=%s", (goal_id,))
    for item in rows or []:
        subtype = str(item.get("subtype") or "").strip()
        if not subtype:
            continue
        target_count = int(item.get("target_count") or 0)
        if target_count <= 0:
            continue
        pg_exec(
            """INSERT INTO miniapp_team_goal_kpi_targets
               (goal_id, operator_id, subtype, target_count, updated_by_user_id, updated_at, created_at)
               VALUES (%s, %s, %s, %s, %s, now(), now())""",
            (goal_id, item["operator_id"], subtype, target_count, user_id),
        )


def list_operator_kpi_fact(operator_ids: list[str] | tuple[str, ...], date_from: str, date_to: str):
    if not operator_ids:
        return []
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_fetch(
        f"""SELECT operator_id,
                  COALESCE(entry_subtype, '') AS subtype,
                  COUNT(*) AS done_count
           FROM income_entries
           WHERE operator_id = ANY(%s::uuid[])
             AND status='approved'
             AND entry_type='kpi'
             AND {clause}
           GROUP BY operator_id, COALESCE(entry_subtype, '')""",
        ([str(x) for x in operator_ids], start_ts, end_ts),
    )


def close_team_goal(goal_id: str, payload_json: str, user_id: str):
    return pg_exec(
        """UPDATE miniapp_team_goals
           SET status='closed',
               payload_json=COALESCE(payload_json, '{}'::jsonb) || %s::jsonb,
               updated_by_user_id=%s,
               updated_at=now()
           WHERE id=%s
             AND status='active'
           RETURNING *""",
        (payload_json, user_id, goal_id),
    )


def update_team_payload(team_id: str, patch: dict):
    return pg_exec(
        """UPDATE miniapp_teams
           SET payload_json = payload_json || %s::jsonb,
               updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (json.dumps(patch or {}), team_id),
    )


def release_team_members(team_id: str):
    """Detach operators when team is disbanded or membership is cleared."""
    pg_exec(
        """UPDATE miniapp_team_members
           SET is_active=false,
               left_at=now(),
               is_primary=false,
               updated_at=now()
           WHERE team_id=%s
             AND is_active=true
             AND left_at IS NULL""",
        (team_id,),
    )


def release_operator_memberships(operator_id: str):
    """Close every active team membership when an operator is removed from the system."""
    pg_exec(
        """UPDATE miniapp_team_members
           SET is_active=false,
               left_at=now(),
               is_primary=false,
               updated_at=now()
           WHERE operator_id=%s
             AND is_active=true
             AND left_at IS NULL""",
        (operator_id,),
    )


def disband_team(team_id: str):
    release_team_members(team_id)
    return pg_exec(
        """UPDATE miniapp_teams
           SET is_active=false,
               updated_at=now()
           WHERE id=%s
             AND is_active=true
           RETURNING *""",
        (team_id,),
    )


def list_team_goals(team_id: str):
    return pg_fetch(
        """SELECT id, status, date_to, created_at, updated_at, payload_json
           FROM miniapp_team_goals
           WHERE team_id=%s
           ORDER BY updated_at DESC""",
        (team_id,),
    )


def list_closed_team_goals(team_id: str, limit: int = 50):
    return pg_fetch(
        """SELECT id, team_id, status, date_from, date_to, goal_amount,
                  created_at, updated_at, payload_json
           FROM miniapp_team_goals
           WHERE team_id=%s AND status='closed'
           ORDER BY updated_at DESC, created_at DESC
           LIMIT %s""",
        (team_id, max(1, min(int(limit), 100))),
    )


def list_closed_team_goals_for_period(date_from: str, date_to: str, limit: int = 500):
    return pg_fetch(
        """SELECT id, team_id, status, date_from, date_to, goal_amount,
                  created_at, updated_at, payload_json
           FROM miniapp_team_goals
           WHERE status='closed'
             AND date_from <= %s::date
             AND date_to >= %s::date
           ORDER BY team_id, updated_at DESC, created_at DESC
           LIMIT %s""",
        (date_to, date_from, max(1, min(int(limit), 1000))),
    )


def list_closed_team_goals_for_range(date_from: str, date_to: str, limit: int = 2000):
    return pg_fetch(
        """SELECT id, team_id, status, date_from, date_to, goal_amount,
                  created_at, updated_at, payload_json
           FROM miniapp_team_goals
           WHERE status='closed'
             AND date_from <= %s::date
             AND date_to >= %s::date
           ORDER BY team_id, date_from, updated_at DESC
           LIMIT %s""",
        (date_to, date_from, max(1, min(int(limit), 5000))),
    )


def team_income_totals(team_id: str, date_from: str | None = None, date_to: str | None = None):
    params: list = []
    date_where = ""
    if date_from and date_to:
        start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
        date_where = f"AND {occurred_at_range_clause('ie.occurred_at')}"
        params.extend([start_ts, end_ts])
    params.append(team_id)
    return pg_one(
        f"""SELECT COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END),0) AS standard_amount,
                   COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END),0) AS alt_amount,
                   COUNT(*) FILTER (WHERE ie.entry_type='kpi') AS kpi_count
            FROM miniapp_team_members tm
            LEFT JOIN income_entries ie
              ON ie.operator_id=tm.operator_id
             AND ie.status='approved'
             AND ie.occurred_at >= tm.joined_at
             AND (tm.left_at IS NULL OR ie.occurred_at <= tm.left_at)
             {date_where}
            WHERE tm.team_id=%s""",
        tuple(params),
    )


def operator_stint_income_totals(operator_id: str, joined_at, left_at=None):
    """Approved income during a membership stint (joined_at .. left_at)."""
    params: list = [operator_id, joined_at]
    left_clause = ""
    if left_at is not None:
        left_clause = "AND ie.occurred_at <= %s"
        params.append(left_at)
    row = pg_one(
        f"""SELECT COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') THEN ie.amount ELSE 0 END),0) AS deposited_amount,
                   COALESCE(SUM(
                     CASE WHEN ie.entry_type IN ('standard','alt')
                          THEN ie.amount * (CASE WHEN COALESCE(o.salary_percent, 0) > 1 THEN COALESCE(o.salary_percent, 0) / 100.0 ELSE COALESCE(o.salary_percent, 0) END)
                          ELSE 0 END
                   ),0) AS earned_amount
            FROM income_entries ie
            INNER JOIN operators o ON o.id = ie.operator_id
            WHERE ie.operator_id=%s
              AND ie.status='approved'
              AND ie.occurred_at >= %s
              {left_clause}""",
        tuple(params),
    )
    return row or {"deposited_amount": 0, "earned_amount": 0}


def list_active_member_operator_ids(team_id: str) -> list[str]:
    rows = pg_fetch(
        """SELECT operator_id
           FROM miniapp_team_members
           WHERE team_id=%s AND is_active=true AND left_at IS NULL""",
        (team_id,),
    )
    return [str(r["operator_id"]) for r in rows if r.get("operator_id")]


def get_member_stint(team_id: str, operator_id: str, *, active_only: bool = True):
    clause = "AND is_active=true AND left_at IS NULL" if active_only else "ORDER BY left_at DESC NULLS FIRST LIMIT 1"
    if active_only:
        return pg_one(
            """SELECT operator_id, joined_at, left_at
               FROM miniapp_team_members
               WHERE team_id=%s AND operator_id=%s
                 AND is_active=true AND left_at IS NULL""",
            (team_id, operator_id),
        )
    return pg_one(
        """SELECT operator_id, joined_at, left_at
           FROM miniapp_team_members
           WHERE team_id=%s AND operator_id=%s
           ORDER BY COALESCE(left_at, now()) DESC, joined_at DESC
           LIMIT 1""",
        (team_id, operator_id),
    )


def insert_team_journal_entry(data: dict):
    ensure_team_journal_table()
    return pg_exec(
        """INSERT INTO miniapp_team_journal
           (source_team_id, team_name, team_color, team_avatar, created_at, closed_at, lifetime_days,
            standard_amount, alt_amount, kpi_count, total_amount, goals_on_time, goals_expired, payload_json)
           VALUES
           (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)
           RETURNING *""",
        (
            data["source_team_id"],
            data["team_name"],
            data.get("team_color") or "#2563eb",
            data.get("team_avatar") or "",
            data.get("created_at"),
            data.get("closed_at"),
            int(data.get("lifetime_days") or 0),
            float(data.get("standard_amount") or 0),
            float(data.get("alt_amount") or 0),
            int(data.get("kpi_count") or 0),
            float(data.get("total_amount") or 0),
            int(data.get("goals_on_time") or 0),
            int(data.get("goals_expired") or 0),
            json.dumps(data.get("payload_json") or {}),
        ),
    )


def list_team_journal():
    ensure_team_journal_table()
    return pg_fetch(
        """SELECT *
           FROM miniapp_team_journal
           ORDER BY closed_at DESC, created_at DESC"""
    )


def list_team_members_disband_snapshot(team_id: str, closed_at):
    """Members detached when the team was disbanded (best-effort for archive cards)."""
    if not team_id:
        return []
    params: list = [str(team_id)]
    time_filter = ""
    if closed_at:
        time_filter = "AND tm.left_at IS NOT NULL AND ABS(EXTRACT(EPOCH FROM (tm.left_at - %s::timestamptz))) <= 300"
        params.append(closed_at)
    else:
        time_filter = "AND tm.left_at IS NOT NULL"
    return pg_fetch(
        f"""SELECT DISTINCT ON (tm.operator_id)
                  tm.operator_id, tm.role, o.display_name, o.telegram_username, u.telegram_id
           FROM miniapp_team_members tm
           JOIN operators o ON o.id=tm.operator_id
           LEFT JOIN app_users u ON u.id=o.user_id
           WHERE tm.team_id=%s::uuid
             {time_filter}
           ORDER BY tm.operator_id, tm.left_at DESC NULLS LAST, o.display_name""",
        tuple(params),
    )


def ensure_team_roster_events_table():
    pg_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_roster_events (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               event_type text NOT NULL,
               team_id uuid NOT NULL,
               operator_id uuid NOT NULL,
               actor_user_id uuid,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
               created_at timestamptz NOT NULL DEFAULT now()
           )"""
    )
    pg_exec(
        "CREATE INDEX IF NOT EXISTS idx_team_roster_events_created ON miniapp_team_roster_events (created_at DESC)"
    )
    pg_exec(
        "CREATE INDEX IF NOT EXISTS idx_team_roster_events_team ON miniapp_team_roster_events (team_id, created_at DESC)"
    )


def insert_team_roster_event(
    event_type: str,
    team_id: str,
    operator_id: str,
    actor_user_id: str | None,
    payload: dict,
):
    ensure_team_roster_events_table()
    return pg_exec(
        """INSERT INTO miniapp_team_roster_events
           (event_type, team_id, operator_id, actor_user_id, payload_json)
           VALUES (%s, %s, %s, %s, %s::jsonb)
           RETURNING *""",
        (event_type, team_id, operator_id, actor_user_id, json.dumps(payload or {})),
    )


def list_team_roster_events():
    ensure_team_roster_events_table()
    return pg_fetch(
        """SELECT e.*,
                  t.name AS team_name,
                  t.color AS team_color,
                  o.display_name AS operator_name,
                  o.telegram_username AS operator_username,
                  u.display_name AS actor_name
           FROM miniapp_team_roster_events e
           LEFT JOIN miniapp_teams t ON t.id = e.team_id
           LEFT JOIN operators o ON o.id = e.operator_id
           LEFT JOIN app_users u ON u.id = e.actor_user_id
           ORDER BY e.created_at DESC"""
    )


def get_user_display_name(user_id: str) -> str:
    if not user_id:
        return "Админ"
    row = pg_one("SELECT display_name FROM app_users WHERE id=%s", (str(user_id),))
    return (row.get("display_name") or "Админ").strip() if row else "Админ"


def get_operator_display_name(operator_id: str) -> str:
    row = pg_one(
        "SELECT display_name, telegram_username FROM operators WHERE id=%s",
        (str(operator_id),),
    )
    if not row:
        return "Оператор"
    return (row.get("display_name") or row.get("telegram_username") or "Оператор").strip()


def ensure_team_journal_table():
    pg_exec(
        """CREATE TABLE IF NOT EXISTS miniapp_team_journal (
               id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
               source_team_id uuid NOT NULL,
               team_name text NOT NULL,
               team_color text NOT NULL DEFAULT '#2563eb',
               team_avatar text NOT NULL DEFAULT '',
               created_at timestamptz,
               closed_at timestamptz NOT NULL DEFAULT now(),
               lifetime_days integer NOT NULL DEFAULT 0,
               standard_amount numeric(12,2) NOT NULL DEFAULT 0,
               alt_amount numeric(12,2) NOT NULL DEFAULT 0,
               kpi_count integer NOT NULL DEFAULT 0,
               total_amount numeric(12,2) NOT NULL DEFAULT 0,
               goals_on_time integer NOT NULL DEFAULT 0,
               goals_expired integer NOT NULL DEFAULT 0,
               payload_json jsonb NOT NULL DEFAULT '{}'::jsonb
           )"""
    )
    pg_exec("CREATE INDEX IF NOT EXISTS idx_team_journal_closed_at ON miniapp_team_journal (closed_at DESC)")
    pg_exec("CREATE INDEX IF NOT EXISTS idx_team_journal_source_team ON miniapp_team_journal (source_team_id)")


def current_month_bounds():
    today = date.today()
    first = today.replace(day=1)
    if today.month == 12:
        next_first = today.replace(year=today.year + 1, month=1, day=1)
    else:
        next_first = today.replace(month=today.month + 1, day=1)
    last = date.fromordinal(next_first.toordinal() - 1)
    return first.isoformat(), last.isoformat()
