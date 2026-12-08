"""Goal-related SQL queries."""

from app.db.date_range import inclusive_date_range_bounds, occurred_at_range_clause
from app.db.pg import pg_exec, pg_fetch, pg_one


def get_team_goal_settings_row():
    return pg_one(
        """SELECT goal_amount, date_from, date_to, created_at, updated_at
           FROM miniapp_team_goal_settings
           WHERE id=1"""
    )


def get_team_total_for_period(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("ie.occurred_at")
    return pg_one(
        f"""SELECT COALESCE(SUM(amount),0) AS total
           FROM income_entries ie
           JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=ie.operator_id
            AND t.goal_id=1
            AND t.target_amount > 0
           WHERE ie.status='approved'
             AND {clause}""",
        (start_ts, end_ts),
    )


def get_agency_goal_row():
    return pg_one("SELECT * FROM miniapp_agency_goal_settings WHERE id=1")


def get_agency_total_between(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_one(
        f"""SELECT COALESCE(SUM(amount),0) AS total
           FROM income_entries
           WHERE status='approved'
             AND {clause}""",
        (start_ts, end_ts),
    )


def get_agency_breakdown_between(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_one(
        f"""SELECT
              COALESCE(SUM(amount) FILTER (WHERE entry_type='standard'),0) AS standard_amount,
              COALESCE(SUM(amount) FILTER (WHERE entry_type='alt'),0) AS alt_amount,
              COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE status='approved'
             AND {clause}""",
        (start_ts, end_ts),
    )


def get_agency_goal_history_rows(limit: int = 50):
    return pg_fetch(
        """SELECT *
           FROM miniapp_agency_goal_history
           ORDER BY fixed_at DESC
           LIMIT %s""",
        (int(limit),),
    )


def get_active_operator_targets():
    return pg_fetch(
        """SELECT o.id AS operator_id,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id,
                  COALESCE(t.target_amount,0) AS target_amount
           FROM operators o
           JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=o.id AND t.goal_id=1
           WHERE o.is_active=true
           ORDER BY operator_name ASC"""
    )


def get_active_operator_by_id(operator_id: str):
    return pg_one("SELECT id FROM operators WHERE id=%s AND is_active=true", (operator_id,))


def upsert_team_goal_settings(goal_amount: float, date_from: str, date_to: str, user_id: str):
    return pg_exec(
        """INSERT INTO miniapp_team_goal_settings
           (id, goal_amount, date_from, date_to, updated_by_user_id, updated_at, created_at)
           VALUES (1, %s, %s, %s, %s, now(), now())
           ON CONFLICT (id) DO UPDATE SET
             goal_amount=%s,
             date_from=%s,
             date_to=%s,
             updated_by_user_id=%s,
             updated_at=now()
           RETURNING goal_amount, date_from, date_to, updated_at""",
        (goal_amount, date_from, date_to, user_id, goal_amount, date_from, date_to, user_id),
    )


def clear_team_goal_operator_targets():
    return pg_exec("DELETE FROM miniapp_team_goal_operator_targets WHERE goal_id=1")


def upsert_team_goal_operator_target(operator_id: str, target_amount: float, user_id: str):
    return pg_exec(
        """INSERT INTO miniapp_team_goal_operator_targets
           (goal_id, operator_id, target_amount, updated_by_user_id, updated_at, created_at)
           VALUES (1, %s, %s, %s, now(), now())
           ON CONFLICT (goal_id, operator_id) DO UPDATE SET
             target_amount=EXCLUDED.target_amount,
             updated_by_user_id=EXCLUDED.updated_by_user_id,
             updated_at=now()""",
        (operator_id, target_amount, user_id),
    )


def get_team_goal_history_rows(limit: int = 100):
    return pg_fetch(
        """SELECT * FROM miniapp_team_goal_history
           ORDER BY fixed_at DESC
           LIMIT %s""",
        (int(limit),),
    )


def get_operator_id_by_telegram(telegram_id: int):
    row = pg_one(
        """SELECT o.id
           FROM operators o
           JOIN app_users u ON u.id=o.user_id
           WHERE u.telegram_id=%s AND o.is_active=true""",
        (telegram_id,),
    )
    return row.get("id") if row else None


def delete_kpi_goal(operator_id: str, subtype: str):
    return pg_exec("DELETE FROM miniapp_kpi_goals WHERE operator_id=%s AND subtype=%s", (operator_id, subtype))


def upsert_kpi_goal(operator_id: str, subtype: str, target: int, user_id: str):
    return pg_exec(
        """INSERT INTO miniapp_kpi_goals
           (operator_id, subtype, target_count, updated_by_user_id, updated_at, created_at)
           VALUES (%s, %s, %s, %s, now(), now())
           ON CONFLICT (operator_id, subtype) DO UPDATE SET
             target_count=%s,
             updated_by_user_id=%s,
             updated_at=now()
           RETURNING operator_id, subtype, target_count, updated_at""",
        (operator_id, subtype, target, user_id, target, user_id),
    )


def get_kpi_goals_rows(date_from: str, date_to: str, operator_id: str | None = None):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    params = [start_ts, end_ts]
    where = ""
    if operator_id:
        where = "WHERE o.id=%s"
        params.append(operator_id)
    return pg_fetch(
        f"""SELECT o.id AS operator_id,
                  u.telegram_id,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  kg.subtype,
                  COALESCE(kg.target_count,0) AS target_count,
                  COALESCE(kf.done_count,0) AS done_count
           FROM operators o
           JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_kpi_goals kg ON kg.operator_id=o.id
           LEFT JOIN (
             SELECT operator_id, COALESCE(entry_subtype,'') AS subtype, COUNT(*) AS done_count
             FROM income_entries
             WHERE status='approved'
               AND entry_type='kpi'
               AND {clause}
             GROUP BY operator_id, COALESCE(entry_subtype,'')
           ) kf ON kf.operator_id=o.id AND kf.subtype=COALESCE(kg.subtype,'')
           {where}
           ORDER BY operator_name, kg.subtype""",
        tuple(params),
    )


def upsert_agency_goal_settings(
    goal_amount: float,
    date_from: str,
    date_to: str,
    user_id: str,
    photo_url: str = "",
    first_half_goal_amount: float = 0,
):
    return pg_exec(
        """INSERT INTO miniapp_agency_goal_settings
           (id, goal_amount, first_half_goal_amount, date_from, date_to, photo_url, updated_by_user_id, updated_at, created_at)
           VALUES (1, %s, %s, %s, %s, %s, %s, now(), now())
           ON CONFLICT (id) DO UPDATE SET
             goal_amount=EXCLUDED.goal_amount,
             first_half_goal_amount=EXCLUDED.first_half_goal_amount,
             date_from=EXCLUDED.date_from,
             date_to=EXCLUDED.date_to,
             photo_url=EXCLUDED.photo_url,
             updated_by_user_id=EXCLUDED.updated_by_user_id,
             updated_at=now()
           RETURNING *""",
        (goal_amount, first_half_goal_amount, date_from, date_to, photo_url or "", user_id),
    )


def insert_agency_goal_history(
    goal_amount: float,
    date_from: str,
    date_to: str,
    total: float,
    pct: int,
    standard_amount: float,
    alt_amount: float,
    kpi_count: int,
    user_id: str,
):
    return pg_exec(
        """INSERT INTO miniapp_agency_goal_history
           (goal_amount, date_from, date_to, agency_total, agency_pct,
            standard_amount, alt_amount, kpi_count, fixed_by_user_id, fixed_at)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,now())
           RETURNING *""",
        (goal_amount, date_from, date_to, total, pct, standard_amount, alt_amount, int(kpi_count or 0), user_id),
    )


def reset_agency_goal_amount(user_id: str):
    return pg_exec(
        """UPDATE miniapp_agency_goal_settings
           SET goal_amount=0,
               first_half_goal_amount=0,
               updated_by_user_id=%s,
               updated_at=now()
           WHERE id=1""",
        (user_id,),
    )


def clear_current_team_goal():
    pg_exec("DELETE FROM miniapp_team_goal_operator_targets WHERE goal_id=1")
    pg_exec("DELETE FROM miniapp_team_goal_settings WHERE id=1")
