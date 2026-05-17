"""Stage 4 analytics SQL."""

from app.db.pg import pg_fetch, pg_one


def hourly_sales(date_from: str, date_to: str):
    return pg_fetch(
        """SELECT EXTRACT(HOUR FROM occurred_at)::int AS hour,
                  COUNT(*) FILTER (WHERE entry_type IN ('standard','alt')) AS sales_count,
                  COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS amount_total,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE status='approved'
             AND occurred_at::date BETWEEN %s::date AND %s::date
           GROUP BY 1
           ORDER BY 1""",
        (date_from, date_to),
    )


def operator_period_rows(date_from: str, date_to: str):
    return pg_fetch(
        """WITH income AS (
             SELECT operator_id,
                    COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS amount_total,
                    COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count,
                    MAX(amount) FILTER (WHERE entry_type IN ('standard','alt')) AS best_check
             FROM income_entries
             WHERE status='approved'
               AND occurred_at::date BETWEEN %s::date AND %s::date
             GROUP BY operator_id
           ),
           shifts AS (
             SELECT operator_id, COALESCE(SUM(duration_minutes),0) AS shift_minutes
             FROM shift_sessions
             WHERE status='closed'
               AND started_at::date BETWEEN %s::date AND %s::date
             GROUP BY operator_id
           )
           SELECT o.id AS operator_id,
                  COALESCE(o.display_name, u.display_name, o.telegram_username) AS operator_name,
                  COALESCE(i.amount_total,0) AS amount_total,
                  COALESCE(i.kpi_count,0) AS kpi_count,
                  i.best_check AS best_check,
                  COALESCE(s.shift_minutes,0) AS shift_minutes
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           LEFT JOIN income i ON i.operator_id=o.id
           LEFT JOIN shifts s ON s.operator_id=o.id
           WHERE o.is_active=true
           ORDER BY amount_total DESC, kpi_count DESC""",
        (date_from, date_to, date_from, date_to),
    )


def operator_daily_kpi_rows(date_from: str, date_to: str):
    return pg_fetch(
        """SELECT operator_id, occurred_at::date AS day,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count,
                  COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS amount_total
           FROM income_entries
           WHERE status='approved'
             AND occurred_at::date BETWEEN %s::date AND %s::date
           GROUP BY operator_id, occurred_at::date
           ORDER BY operator_id, day""",
        (date_from, date_to),
    )


def previous_operator_amount(operator_id: str, date_from: str, date_to: str):
    return pg_one(
        """SELECT COALESCE(SUM(amount),0) AS amount_total
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND occurred_at::date BETWEEN %s::date AND %s::date""",
        (operator_id, date_from, date_to),
    )
