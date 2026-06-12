from __future__ import annotations

from app.db.pg import pg_fetch


def operators_last_kpi_date(team_ids: list[str] | None = None):
    params: list = []
    team_where = ""
    if team_ids:
        team_where = "AND tm.team_id = ANY(%s::uuid[])"
        params.append([str(x) for x in team_ids])
    return pg_fetch(
        f"""SELECT
               o.id AS operator_id,
               COALESCE(o.display_name, u.display_name, o.telegram_username, 'Operator') AS operator_name,
               MAX(CASE WHEN ie.entry_type='kpi' AND ie.status='approved' THEN ie.occurred_at::date ELSE NULL END) AS last_kpi_date,
               MAX(CASE WHEN ie.status='approved' AND ie.entry_type IN ('standard','alt') THEN ie.occurred_at::date ELSE NULL END) AS last_sale_date
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_members tm
             ON tm.operator_id=o.id
            AND tm.is_active=true
            AND tm.left_at IS NULL
            AND tm.is_primary=true
           LEFT JOIN miniapp_teams t ON t.id=tm.team_id AND t.is_active=true
           LEFT JOIN income_entries ie ON ie.operator_id=o.id
           WHERE o.is_active=true
             AND (tm.team_id IS NULL OR t.id IS NOT NULL)
             {team_where}
           GROUP BY o.id, o.display_name, u.display_name, o.telegram_username
           ORDER BY operator_name""",
        tuple(params),
    )


def operators_goal_progress(team_ids: list[str] | None = None):
    params: list = []
    team_where = ""
    if team_ids:
        team_where = "AND tm.team_id = ANY(%s::uuid[])"
        params.append([str(x) for x in team_ids])
    return pg_fetch(
        f"""SELECT
               o.id AS operator_id,
               COALESCE(o.display_name, u.display_name, o.telegram_username, 'Operator') AS operator_name,
               u.telegram_id,
               tm.team_id,
               t.name AS team_name,
               COALESCE(tgt.target_amount, 0) AS target_amount,
               COALESCE(SUM(CASE WHEN ie.status='approved' AND ie.entry_type IN ('standard','alt') THEN ie.amount ELSE 0 END),0) AS done_amount
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_members tm
             ON tm.operator_id=o.id
            AND tm.is_active=true
            AND tm.left_at IS NULL
            AND tm.is_primary=true
           LEFT JOIN miniapp_teams t ON t.id=tm.team_id AND t.is_active=true
           LEFT JOIN miniapp_team_goals g
             ON g.team_id=tm.team_id
            AND g.status='active'
           LEFT JOIN miniapp_team_goal_targets tgt
             ON tgt.goal_id=g.id
            AND tgt.operator_id=o.id
           LEFT JOIN income_entries ie
             ON ie.operator_id=o.id
            AND ie.occurred_at >= g.date_from
            AND ie.occurred_at < (g.date_to + INTERVAL '1 day')
           WHERE o.is_active=true
             AND (tm.team_id IS NULL OR t.id IS NOT NULL)
             {team_where}
           GROUP BY o.id, o.display_name, u.display_name, o.telegram_username, u.telegram_id, tm.team_id, t.name, tgt.target_amount
           ORDER BY operator_name""",
        tuple(params),
    )

