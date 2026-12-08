"""Operator SQL queries."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def get_active_operators_with_user():
    return pg_fetch(
        """SELECT o.*, u.telegram_id, u.username, u.photo_url, u.display_name AS user_display_name,
                  COALESCE(inc.total_earned, 0) AS total_earned,
                  COALESCE(inc.standard_earned, 0) AS standard_earned,
                  COALESCE(inc.alt_earned, 0) AS alt_earned,
                  COALESCE(inc.kpi_count, 0) AS kpi_count
           FROM operators o
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN (
             SELECT ie.operator_id,
                    COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS total_earned,
                    COALESCE(SUM(CASE WHEN ie.entry_type='standard' AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS standard_earned,
                    COALESCE(SUM(CASE WHEN ie.entry_type='alt' AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS alt_earned,
                    COUNT(*) FILTER (WHERE ie.entry_type='kpi' AND ie.status='approved') AS kpi_count
             FROM income_entries ie
             GROUP BY ie.operator_id
           ) inc ON inc.operator_id = o.id
           WHERE o.is_active = true
           ORDER BY o.display_name"""
    )


def get_active_operator_with_user(operator_id: str):
    return pg_one(
        """SELECT o.*, u.telegram_id, u.username, u.photo_url, u.display_name AS user_display_name,
                  COALESCE(inc.total_earned, 0) AS total_earned,
                  COALESCE(inc.standard_earned, 0) AS standard_earned,
                  COALESCE(inc.alt_earned, 0) AS alt_earned,
                  COALESCE(inc.kpi_count, 0) AS kpi_count
           FROM operators o
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN (
             SELECT ie.operator_id,
                    COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS total_earned,
                    COALESCE(SUM(CASE WHEN ie.entry_type='standard' AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS standard_earned,
                    COALESCE(SUM(CASE WHEN ie.entry_type='alt' AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS alt_earned,
                    COUNT(*) FILTER (WHERE ie.entry_type='kpi' AND ie.status='approved') AS kpi_count
             FROM income_entries ie
             WHERE ie.operator_id = %s
             GROUP BY ie.operator_id
           ) inc ON inc.operator_id = o.id
           WHERE o.is_active = true AND o.id = %s
           LIMIT 1""",
        (operator_id, operator_id),
    )


def list_deactivated_operators_summary():
    return pg_fetch(
        """SELECT o.id,
                  o.user_id,
                  o.display_name,
                  o.telegram_username,
                  o.avatar_color,
                  o.joined_at,
                  o.other_contact,
                  o.note,
                  o.updated_at AS deactivated_at,
                  u.telegram_id,
                  u.username,
                  u.photo_url,
                  u.display_name AS user_display_name,
                  u.status AS user_status,
                  COALESCE(inc.total_earned, 0) AS total_earned,
                  COALESCE(pay.paid_total, 0) AS paid_total,
                  COALESCE(pay.pending_total, 0) AS pending_total,
                  COALESCE(pay.pending_count, 0) AS pending_count
           FROM operators o
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN (
             SELECT ie.operator_id,
                    COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS total_earned
             FROM income_entries ie
             GROUP BY ie.operator_id
           ) inc ON inc.operator_id = o.id
           LEFT JOIN (
             SELECT p.operator_id,
                    COALESCE(SUM(CASE WHEN COALESCE(p.payload_json->>'status','pending')='paid' THEN p.total_amount ELSE 0 END), 0) AS paid_total,
                    COALESCE(SUM(CASE WHEN COALESCE(p.payload_json->>'status','pending')='pending' THEN p.total_amount ELSE 0 END), 0) AS pending_total,
                    COUNT(*) FILTER (WHERE COALESCE(p.payload_json->>'status','pending')='pending') AS pending_count
             FROM miniapp_operator_payouts p
             GROUP BY p.operator_id
           ) pay ON pay.operator_id = o.id
           WHERE o.is_active = false
           ORDER BY o.updated_at DESC NULLS LAST, o.display_name ASC NULLS LAST"""
    )


def list_active_operators():
    return pg_fetch(
        """SELECT o.*, u.telegram_id, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           WHERE o.is_active=true
           ORDER BY operator_name ASC"""
    )


def list_operators_for_payroll():
    return pg_fetch(
        """SELECT o.*, u.telegram_id, COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name
           FROM operators o
           LEFT JOIN app_users u ON u.id=o.user_id
           WHERE o.is_active=true
              OR EXISTS (
                SELECT 1
                FROM miniapp_operator_payouts p
                WHERE p.operator_id=o.id
                  AND COALESCE(p.payload_json->>'status','pending')='pending'
              )
           ORDER BY operator_name ASC"""
    )


def get_app_user_by_telegram_id(tg_id: int):
    return pg_one("SELECT * FROM app_users WHERE telegram_id = %s", (tg_id,))


def create_operator_app_user(tg_id: int, display_name: str, username: str | None, photo_url: str | None):
    return pg_exec(
        """INSERT INTO app_users (telegram_id, role, display_name, username, photo_url, status)
           VALUES (%s, 'operator', %s, %s, %s, 'active')
           RETURNING *""",
        (tg_id, display_name, username, photo_url),
    )


def activate_operator_app_user(user_id: str):
    return pg_exec(
        """UPDATE app_users
           SET role='operator', status='active', updated_at=now()
           WHERE id=%s""",
        (user_id,),
    )


def get_operator_by_user_id(user_id: str):
    return pg_one("SELECT * FROM operators WHERE user_id = %s", (user_id,))


def upsert_operator_by_user_id(
    display_name: str,
    telegram_username: str,
    avatar_color: str,
    other_contact: str,
    note: str,
    user_id: str,
):
    return pg_exec(
        """UPDATE operators SET display_name=%s, telegram_username=%s, avatar_color=%s,
           other_contact=%s, note=%s, is_active=true, updated_at=now()
           WHERE user_id=%s RETURNING *""",
        (display_name, telegram_username, avatar_color, other_contact, note, user_id),
    )


def insert_operator(
    user_id: str | None,
    telegram_username: str,
    display_name: str | None,
    joined_at: str,
    avatar_color: str,
    other_contact: str,
    note: str,
):
    return pg_exec(
        """INSERT INTO operators
           (user_id, telegram_username, display_name, joined_at,
            goal_amount_month, salary_percent, bonus_percent,
            avatar_color, other_contact, note, is_active)
           VALUES (%s,%s,%s,%s,0,0.20,0,%s,%s,%s,true)
           ON CONFLICT (telegram_username) DO UPDATE SET
             display_name  = EXCLUDED.display_name,
             avatar_color  = EXCLUDED.avatar_color,
             other_contact = EXCLUDED.other_contact,
             note          = EXCLUDED.note,
             user_id       = COALESCE(EXCLUDED.user_id, operators.user_id),
             is_active     = true,
             updated_at    = now()
           RETURNING *""",
        (user_id, telegram_username, display_name, joined_at, avatar_color, other_contact, note),
    )


def update_operator_dynamic(op_id: str, fields_sql: str, vals: list):
    return pg_exec(
        f"UPDATE operators SET {fields_sql}, updated_at=now() WHERE id=%s RETURNING *",
        vals + [op_id],
    )


def get_operator_user_ref(op_id: str):
    return pg_one("SELECT user_id FROM operators WHERE id=%s", (op_id,))


def deactivate_operator_by_id(op_id: str):
    return pg_exec(
        "UPDATE operators SET is_active=false, updated_at=now() WHERE id=%s RETURNING *",
        (op_id,),
    )


def find_active_operator_by_user_id(user_id: str):
    return pg_one("SELECT id FROM operators WHERE user_id=%s AND is_active=true LIMIT 1", (user_id,))


def disable_operator_app_user(user_id: str):
    return pg_exec(
        "UPDATE app_users SET status='disabled', updated_at=now() WHERE id=%s AND role='operator'",
        (user_id,),
    )
