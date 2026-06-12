"""Stage 4 analytics SQL."""

from app.db.date_range import inclusive_date_range_bounds, occurred_at_range_clause
from app.db.pg import pg_fetch, pg_one


def _range_params(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    return start_ts, end_ts


def hourly_sales(date_from: str, date_to: str):
    start_ts, end_ts = _range_params(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_fetch(
        f"""SELECT EXTRACT(HOUR FROM occurred_at)::int AS hour,
                  COUNT(*) FILTER (WHERE entry_type IN ('standard','alt')) AS sales_count,
                  COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS amount_total,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count
           FROM income_entries
           WHERE status='approved'
             AND {clause}
           GROUP BY 1
           ORDER BY 1""",
        (start_ts, end_ts),
    )


def operator_period_rows(date_from: str, date_to: str):
    start_ts, end_ts = _range_params(date_from, date_to)
    income_clause = occurred_at_range_clause("occurred_at")
    shift_clause = occurred_at_range_clause("started_at")
    return pg_fetch(
        f"""WITH income AS (
             SELECT operator_id,
                    COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS amount_total,
                    COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count,
                    MAX(amount) FILTER (WHERE entry_type IN ('standard','alt')) AS best_check
             FROM income_entries
             WHERE status='approved'
               AND {income_clause}
             GROUP BY operator_id
           ),
           shifts AS (
             SELECT operator_id, COALESCE(SUM(duration_minutes),0) AS shift_minutes
             FROM shift_sessions
             WHERE status='closed'
               AND {shift_clause}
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
        (start_ts, end_ts, start_ts, end_ts),
    )


def operator_daily_kpi_rows(date_from: str, date_to: str):
    start_ts, end_ts = _range_params(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_fetch(
        f"""SELECT operator_id, occurred_at::date AS day,
                  COUNT(*) FILTER (WHERE entry_type='kpi') AS kpi_count,
                  COALESCE(SUM(CASE WHEN entry_type IN ('standard','alt') THEN amount ELSE 0 END),0) AS amount_total
           FROM income_entries
           WHERE status='approved'
             AND {clause}
           GROUP BY operator_id, occurred_at::date
           ORDER BY operator_id, day""",
        (start_ts, end_ts),
    )


def previous_operator_amount(operator_id: str, date_from: str, date_to: str):
    start_ts, end_ts = _range_params(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    return pg_one(
        f"""SELECT COALESCE(SUM(amount),0) AS amount_total
           FROM income_entries
           WHERE operator_id=%s
             AND status='approved'
             AND entry_type IN ('standard','alt')
             AND {clause}""",
        (operator_id, start_ts, end_ts),
    )


def previous_operator_amounts(date_from: str, date_to: str):
    start_ts, end_ts = _range_params(date_from, date_to)
    clause = occurred_at_range_clause("occurred_at")
    rows = pg_fetch(
        f"""SELECT operator_id,
                   COALESCE(SUM(amount),0) AS amount_total
           FROM income_entries
           WHERE status='approved'
             AND entry_type IN ('standard','alt')
             AND {clause}
           GROUP BY operator_id""",
        (start_ts, end_ts),
    )
    return {str(row.get("operator_id") or ""): row for row in rows}
