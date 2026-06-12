"""Shift-related SQL queries."""

from app.db.date_range import inclusive_date_range_bounds, occurred_at_range_clause
from app.db.pg import pg_exec, pg_fetch, pg_one


def get_team_goal_operator_rows(date_from: str, date_to: str, now_d: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    income_clause = occurred_at_range_clause("occurred_at")
    return pg_fetch(
        f"""SELECT o.id AS operator_id,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id AS telegram_id,
                  COALESCE(t.target_amount,0) AS target_amount,
                  COALESCE(ie.total,0) AS total,
                  COALESCE(sa_all.shift_days_total,0) AS shift_days_total,
                  COALESCE(sa_left.shift_days_left,0) AS shift_days_left,
                  COALESCE(sw.shift_days_worked,0) AS shift_days_worked,
                  COALESCE(sm.shift_days_missed,0) AS shift_days_missed
           FROM operators o
           JOIN app_users u ON u.id=o.user_id
           LEFT JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=o.id AND t.goal_id=1
           LEFT JOIN (
             SELECT operator_id, COALESCE(SUM(amount),0) AS total
             FROM income_entries
             WHERE status='approved'
               AND {income_clause}
             GROUP BY operator_id
           ) ie ON ie.operator_id=o.id
           LEFT JOIN (
             SELECT operator_id, COUNT(DISTINCT shift_date) AS shift_days_total
             FROM shift_assignments
             WHERE status='approved'
               AND shift_date BETWEEN %s::date AND %s::date
             GROUP BY operator_id
           ) sa_all ON sa_all.operator_id=o.id
           LEFT JOIN (
             SELECT operator_id, COUNT(DISTINCT shift_date) AS shift_days_left
             FROM shift_assignments
             WHERE status='approved'
               AND shift_date BETWEEN GREATEST(%s::date, %s::date) AND %s::date
             GROUP BY operator_id
           ) sa_left ON sa_left.operator_id=o.id
           LEFT JOIN (
             SELECT a.operator_id, COUNT(DISTINCT a.shift_date) AS shift_days_worked
             FROM shift_assignments a
             JOIN shift_sessions ss
               ON ss.operator_id=a.operator_id
              AND ss.started_at::date = a.shift_date
             WHERE a.status='approved'
               AND a.shift_date BETWEEN %s::date AND %s::date
             GROUP BY a.operator_id
           ) sw ON sw.operator_id=o.id
           LEFT JOIN (
             SELECT a.operator_id, COUNT(DISTINCT a.shift_date) AS shift_days_missed
             FROM shift_assignments a
             WHERE a.status='approved'
               AND a.shift_date BETWEEN %s::date AND %s::date
               AND a.shift_date < %s::date
               AND NOT EXISTS (
                 SELECT 1 FROM shift_sessions ss
                 WHERE ss.operator_id=a.operator_id
                   AND ss.started_at::date = a.shift_date
               )
             GROUP BY a.operator_id
           ) sm ON sm.operator_id=o.id
           WHERE o.is_active=true
           ORDER BY total DESC, operator_name ASC""",
        (
            start_ts,
            end_ts,
            date_from,
            date_to,
            now_d,
            date_from,
            date_to,
            date_from,
            date_to,
            date_from,
            date_to,
            now_d,
        ),
    )


def list_active_shift_sessions():
    return pg_fetch(
        """SELECT ss.*,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id,
                  u.username
           FROM shift_sessions ss
           JOIN operators o ON o.id=ss.operator_id
           JOIN app_users u ON u.id=o.user_id
           WHERE ss.status='opened'
           ORDER BY ss.started_at DESC"""
    )


def get_open_shift_session(operator_id: str):
    return pg_one(
        """SELECT *
           FROM shift_sessions
           WHERE operator_id=%s AND status='opened'
           ORDER BY started_at DESC
           LIMIT 1""",
        (operator_id,),
    )


def get_approved_shift_assignment_id(operator_id: str, shift_date_iso: str):
    return pg_one(
        """SELECT id FROM shift_assignments
           WHERE operator_id=%s AND shift_date=%s::date AND status='approved'
           ORDER BY created_at DESC LIMIT 1""",
        (operator_id, shift_date_iso),
    )


def create_shift_session(session_id: str, operator_id: str, shift_assignment_id: str | None):
    return pg_exec(
        """INSERT INTO shift_sessions
           (id, operator_id, shift_assignment_id, started_at, status, created_at, updated_at)
           VALUES (%s, %s, %s, now(), 'opened', now(), now())
           RETURNING *""",
        (session_id, operator_id, shift_assignment_id),
    )


def close_shift_session(session_id: str, proof_screen_token: str | None):
    return pg_exec(
        """UPDATE shift_sessions
           SET ended_at=now(),
                proof_screen_token=%s,
                close_review_status='none',
                close_review_payload_json='{}'::jsonb,
                status='closed',
                updated_at=now()
            WHERE id=%s
            RETURNING *""",
        (proof_screen_token, session_id),
    )


def list_shift_submissions(date_from: str, date_to: str, operator_id: str | None = None):
    params = [date_from, date_to]
    op_filter = ""
    if operator_id:
        op_filter = "AND s.operator_id=%s"
        params.append(operator_id)
    return pg_fetch(
        f"""SELECT s.*,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id,
                  u.username
           FROM shift_submissions s
           JOIN operators o ON o.id=s.operator_id
           JOIN app_users u ON u.id=o.user_id
           WHERE s.period_end >= %s::date
             AND s.period_start <= %s::date
             {op_filter}
           ORDER BY s.created_at DESC
           LIMIT 500""",
        tuple(params),
    )


def list_shift_assignments(date_from: str, date_to: str, operator_id: str | None = None):
    params = [date_from, date_to]
    op_filter = ""
    if operator_id:
        op_filter = "AND a.operator_id=%s"
        params.append(operator_id)
    return pg_fetch(
        f"""SELECT a.*,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  u.telegram_id,
                  u.username
           FROM shift_assignments a
           JOIN operators o ON o.id=a.operator_id
           JOIN app_users u ON u.id=o.user_id
           WHERE a.shift_date BETWEEN %s::date AND %s::date
             {op_filter}
           ORDER BY a.shift_date, operator_name""",
        tuple(params),
    )


def list_worked_shift_dates(date_from: str, date_to: str, operator_id: str | None = None):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    params = [start_ts, end_ts]
    op_filter = ""
    if operator_id:
        op_filter = "AND ss.operator_id=%s"
        params.append(operator_id)
    return pg_fetch(
        f"""SELECT DISTINCT ss.operator_id, ss.started_at::date AS shift_date
           FROM shift_sessions ss
           WHERE ss.started_at >= %s
             AND ss.started_at < %s
             {op_filter}""",
        tuple(params),
    )


def create_shift_submission(submission_id: str, operator_id: str, period_start: str, period_end: str, payload_json: str):
    return pg_exec(
        """INSERT INTO shift_submissions
           (id, operator_id, period_start, period_end, status, payload_json, submitted_at, created_at, updated_at)
           VALUES (%s, %s, %s, %s, 'submitted', %s::jsonb, now(), now(), now())
           RETURNING *""",
        (submission_id, operator_id, period_start, period_end, payload_json),
    )


def cancel_unapproved_shift_assignments(operator_id: str, period_start: str, period_end: str):
    return pg_exec(
        """UPDATE shift_assignments
           SET status='cancelled', updated_at=now()
           WHERE operator_id=%s
             AND shift_date BETWEEN %s::date AND %s::date
             AND status <> 'approved'""",
        (operator_id, period_start, period_end),
    )


def insert_planned_shift_assignment(
    assignment_id: str,
    submission_id: str,
    operator_id: str,
    shift_date: str,
    created_by: str,
):
    return pg_exec(
        """INSERT INTO shift_assignments
           (id, submission_id, operator_id, shift_date, shift_type, status, created_by, created_at, updated_at)
           VALUES (%s, %s, %s, %s, 'regular', 'planned', %s, now(), now())""",
        (assignment_id, submission_id, operator_id, shift_date, created_by),
    )


def dismiss_pending_shift_notifications(operator_id: str):
    return pg_exec(
        """UPDATE admin_notifications
           SET status='dismissed', dismissed_at=now()
           WHERE related_entity_type='shift_submission'
             AND operator_id=%s
             AND status='new'""",
        (operator_id,),
    )


def insert_shift_admin_notification(submission_id: str, operator_id: str, title: str, body: str, payload_json: str):
    return pg_exec(
        """INSERT INTO admin_notifications
           (type, related_entity_type, related_entity_id, operator_id, status, title, body, payload_json)
           VALUES ('payment_confirmation','shift_submission',%s,%s,'new',%s,%s,%s::jsonb)""",
        (submission_id, operator_id, title, body, payload_json),
    )


def get_shift_submission(submission_id: str, conn=None):
    return pg_one("SELECT * FROM shift_submissions WHERE id=%s", (submission_id,), conn=conn)


def approve_shift_submission(submission_id: str, user_id: str, conn=None):
    return pg_exec(
        """UPDATE shift_submissions
           SET status='approved', approved_at=now(), approved_by=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (user_id, submission_id),
        conn=conn,
    )


def reject_shift_submission(submission_id: str, conn=None):
    return pg_exec(
        """UPDATE shift_submissions
           SET status='rework', updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (submission_id,),
        conn=conn,
    )


def cancel_other_approved_assignments(operator_id: str, period_start: str, period_end: str, submission_id: str, conn=None):
    return pg_exec(
        """UPDATE shift_assignments
           SET status='cancelled', updated_at=now()
           WHERE operator_id=%s
             AND shift_date BETWEEN %s::date AND %s::date
             AND submission_id IS DISTINCT FROM %s
             AND status='approved'""",
        (operator_id, period_start, period_end, submission_id),
        conn=conn,
    )


def approve_assignments_for_submission(submission_id: str, conn=None):
    return pg_exec(
        """UPDATE shift_assignments
           SET status='approved', updated_at=now()
           WHERE submission_id=%s AND status <> 'cancelled'""",
        (submission_id,),
        conn=conn,
    )


def cancel_assignments_for_submission(submission_id: str, conn=None):
    return pg_exec(
        """UPDATE shift_assignments
           SET status='cancelled', updated_at=now()
           WHERE submission_id=%s AND status <> 'approved'""",
        (submission_id,),
        conn=conn,
    )


def resolve_shift_admin_notification(submission_id: str, status: str, conn=None):
    return pg_exec(
        """UPDATE admin_notifications
           SET status=%s, resolved_at=now()
           WHERE related_entity_type='shift_submission'
             AND related_entity_id=%s
             AND status='new'""",
        (status, submission_id),
        conn=conn,
    )
