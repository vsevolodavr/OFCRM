from __future__ import annotations

from app.db.pg import pg_fetch


def _team_filter(team_ids: list[str] | None):
    if team_ids is None:
        return "", []
    return "AND tm.team_id = ANY(%s::uuid[])", [[str(x) for x in team_ids]]


def best_check_holder(date_from: str, date_to: str, team_ids: list[str] | None = None):
    """Top single check (standard/alt) in date range for scope."""
    team_sql, team_params = _team_filter(team_ids)
    params: list = [date_from, date_to, *team_params]
    rows = pg_fetch(
        f"""SELECT ie.operator_id,
                  COALESCE(o.display_name, u.display_name, o.telegram_username, 'Operator') AS operator_name,
                  u.telegram_id,
                  tm.team_id,
                  t.name AS team_name,
                  ie.amount,
                  ie.occurred_at,
                  ie.id AS income_entry_id
           FROM income_entries ie
           JOIN operators o ON o.id = ie.operator_id
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN miniapp_team_members tm
             ON tm.operator_id = o.id
            AND tm.is_active = true
            AND tm.left_at IS NULL
            AND tm.is_primary = true
           LEFT JOIN miniapp_teams t ON t.id = tm.team_id AND t.is_active = true
           WHERE ie.status = 'approved'
             AND ie.entry_type IN ('standard', 'alt')
             AND ie.occurred_at::date BETWEEN %s::date AND %s::date
             AND o.is_active = true
             AND tm.team_id IS NOT NULL
             AND t.id IS NOT NULL
             {team_sql}
           ORDER BY ie.amount DESC, ie.occurred_at DESC
           LIMIT 1""",
        tuple(params),
    )
    return rows[0] if rows else None
