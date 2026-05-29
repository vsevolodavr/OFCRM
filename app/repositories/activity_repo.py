from __future__ import annotations

from app.db.pg import pg_exec, pg_fetch, pg_one


def list_feed(limit: int = 50, team_ids: list[str] | None = None, since=None):
    params: list = [max(1, min(int(limit or 50), 200))]
    clauses = []
    if team_ids is not None:
        clauses.append("(ae.team_id = ANY(%s::uuid[]) OR ae.team_id IS NULL)")
        params = [[str(x) for x in team_ids], *params]
    if since:
        clauses.append("ae.created_at >= %s::timestamptz")
        if team_ids is not None:
            params.insert(1, since)
        else:
            params.insert(0, since)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    return pg_fetch(
        f"""SELECT ae.id, ae.event_type, ae.team_id, ae.operator_id, ae.income_entry_id,
                  ae.amount, ae.kpi_count, ae.payload_json, ae.created_at,
                  t.name AS team_name,
                  COALESCE(o.display_name, u.display_name, o.telegram_username) AS operator_name
           FROM activity_events ae
           LEFT JOIN miniapp_teams t ON t.id=ae.team_id
           LEFT JOIN operators o ON o.id=ae.operator_id
           LEFT JOIN app_users u ON u.id=o.user_id
           {where}
           ORDER BY ae.created_at DESC
           LIMIT %s""",
        tuple(params),
    )


def add_event(
    event_type: str,
    *,
    team_id: str | None = None,
    operator_id: str | None = None,
    income_entry_id: str | None = None,
    amount: float | None = None,
    kpi_count: int | None = None,
    payload_json: str = "{}",
    dedupe_key: str | None = None,
    conn=None,
):
    return pg_exec(
        """INSERT INTO activity_events
           (event_type, team_id, operator_id, income_entry_id, amount, kpi_count, payload_json, dedupe_key)
           VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s)
           ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
           RETURNING id, event_type, created_at""",
        (event_type, team_id, operator_id, income_entry_id, amount, kpi_count, payload_json, dedupe_key),
        conn=conn,
    )


def get_operator_primary_team_id(operator_id: str, conn=None):
    row = pg_one(
        """SELECT tm.team_id
           FROM miniapp_team_members tm
           WHERE tm.operator_id=%s
             AND tm.is_active=true
             AND tm.is_primary=true
           ORDER BY tm.joined_at DESC
           LIMIT 1""",
        (operator_id,),
        conn=conn,
    )
    return str(row.get("team_id")) if row and row.get("team_id") else None
