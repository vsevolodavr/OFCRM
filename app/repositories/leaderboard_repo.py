from __future__ import annotations

from app.db.date_range import inclusive_date_range_bounds, occurred_at_range_clause
from app.db.pg import pg_fetch, pg_one


def period_income_rows(
    date_from: str,
    date_to: str,
    team_ids: list[str] | None = None,
    *,
    range_kind: str = "date",
):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    income_clause = occurred_at_range_clause("ie.occurred_at")
    shift_clause = occurred_at_range_clause("ss.started_at")
    params: list = [start_ts, end_ts, start_ts, end_ts]
    team_filter = ""
    if team_ids:
        params.append([str(x) for x in team_ids])
        team_filter = "AND tm.team_id = ANY(%s::uuid[])"
    if range_kind == "timestamp":
        income_filter = f"AND {income_clause}"
        shift_filter = f"WHERE {shift_clause}"
    else:
        income_filter = f"AND {income_clause}"
        shift_filter = f"WHERE {shift_clause}"
    return pg_fetch(
        f"""SELECT
               o.id AS operator_id,
               COALESCE(o.display_name, u.display_name, o.telegram_username, 'Operator') AS operator_name,
               u.telegram_id,
               tm.team_id,
               t.name AS team_name,
               COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') THEN ie.amount ELSE 0 END),0) AS amount_total,
               COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END),0) AS standard_amount,
               COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END),0) AS alt_amount,
               COUNT(*) FILTER (WHERE ie.entry_type='kpi') AS kpi_count,
               COALESCE(MAX(CASE WHEN ie.entry_type IN ('standard','alt') THEN ie.amount ELSE NULL END), 0) AS best_check,
               COALESCE(sw.shifts_worked, 0) AS shifts_worked
           FROM operators o
           INNER JOIN miniapp_team_members tm
             ON tm.operator_id = o.id
           INNER JOIN miniapp_teams t ON t.id = tm.team_id AND t.is_active = true
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN income_entries ie
             ON ie.operator_id = o.id
            AND ie.status = 'approved'
            AND ie.occurred_at >= tm.joined_at
            AND (tm.left_at IS NULL OR ie.occurred_at <= tm.left_at)
            {income_filter}
           LEFT JOIN (
             SELECT ss.operator_id, COUNT(*) AS shifts_worked
             FROM shift_sessions ss
             {shift_filter}
             GROUP BY ss.operator_id
           ) sw ON sw.operator_id = o.id
           WHERE o.is_active = true
             AND tm.team_id IS NOT NULL
             {team_filter}
           GROUP BY o.id, o.display_name, u.display_name, o.telegram_username, u.telegram_id,
                    tm.team_id, t.name, sw.shifts_worked
           ORDER BY amount_total DESC, kpi_count DESC, best_check DESC""",
        tuple(params),
    )


def active_team_ids_for_operator(operator_id: str) -> list[str]:
    rows = pg_fetch(
        """SELECT team_id
           FROM miniapp_team_members
           WHERE operator_id=%s
             AND is_active=true
             AND left_at IS NULL""",
        (operator_id,),
    )
    return [str(r["team_id"]) for r in rows if r.get("team_id")]


def active_goal_for_team(team_id: str):
    return pg_one(
        """SELECT id, goal_amount, kpi_goal, date_from, date_to
           FROM miniapp_team_goals
           WHERE team_id=%s AND status='active'
           ORDER BY updated_at DESC
           LIMIT 1""",
        (team_id,),
    )
