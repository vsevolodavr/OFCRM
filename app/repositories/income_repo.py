"""Income-related SQL queries."""

from app.db.date_range import (
    coalesce_timestamptz_business_date_sql,
    inclusive_date_range_bounds,
    occurred_at_range_clause,
    timestamptz_to_business_date_sql,
)
from app.db.pg import pg_exec, pg_fetch, pg_one


def get_team_goal_daily_rows(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    clause = occurred_at_range_clause("ie.occurred_at")
    business_day_sql = timestamptz_to_business_date_sql("ie.occurred_at")
    return pg_fetch(
        f"""SELECT {business_day_sql} AS d, COALESCE(SUM(ie.amount),0) AS total
           FROM income_entries ie
           JOIN miniapp_team_goal_operator_targets t
             ON t.operator_id=ie.operator_id
            AND t.goal_id=1
            AND t.target_amount > 0
           WHERE ie.status='approved'
             AND {clause}
           GROUP BY {business_day_sql}
           ORDER BY d""",
        (start_ts, end_ts),
    )


def list_income_admin(where_sql: str, params: tuple):
    return pg_fetch(
        f"""SELECT ie.*, o.display_name AS operator_name, m.name AS model_name
           FROM income_entries ie
           JOIN operators o ON o.id = ie.operator_id
           JOIN models    m ON m.id = ie.model_id
           {where_sql}
           ORDER BY ie.created_at DESC
           LIMIT 5000""",
        params,
    )


def list_income_operator(where_sql: str, params: tuple):
    return pg_fetch(
        f"""SELECT ie.*, m.name AS model_name
           FROM income_entries ie
           JOIN models m ON m.id = ie.model_id
           {where_sql}
           AND m.is_active = true
           ORDER BY ie.created_at DESC
           LIMIT 5000""",
        params,
    )


def list_income_summary_admin(where_sql: str, params: tuple, limit: int = 120):
    return pg_fetch(
        f"""SELECT ie.*, o.display_name AS operator_name, m.name AS model_name
           FROM income_entries ie
           JOIN operators o ON o.id = ie.operator_id
           JOIN models    m ON m.id = ie.model_id
           {where_sql}
           ORDER BY COALESCE(ie.occurred_at, ie.created_at) DESC, ie.created_at DESC
           LIMIT %s""",
        (*params, int(limit)),
    )


def list_income_summary_operator(where_sql: str, params: tuple, limit: int = 120):
    return pg_fetch(
        f"""SELECT ie.*, m.name AS model_name
           FROM income_entries ie
           JOIN models m ON m.id = ie.model_id
           {where_sql}
           AND m.is_active = true
           ORDER BY COALESCE(ie.occurred_at, ie.created_at) DESC, ie.created_at DESC
           LIMIT %s""",
        (*params, int(limit)),
    )


def income_totals(where_sql: str, params: tuple):
    return pg_one(
        f"""SELECT COALESCE(SUM(amount) FILTER (WHERE status='approved'),0) AS approved_amount,
                  COUNT(*) FILTER (WHERE status='approved') AS approved_count,
                  COALESCE(SUM(amount) FILTER (WHERE status='pending_admin'),0) AS pending_amount,
                  COUNT(*) FILTER (WHERE status='pending_admin') AS pending_count
           FROM income_entries ie
           {where_sql}""",
        params,
    )


def income_daily_totals(where_sql: str, params: tuple):
    business_day_sql = coalesce_timestamptz_business_date_sql("ie.occurred_at", "ie.created_at")
    return pg_fetch(
        f"""SELECT {business_day_sql} AS day,
                  COALESCE(SUM(ie.amount),0) AS amount,
                  COUNT(*) AS count
           FROM income_entries ie
           {where_sql}
             AND ie.status='approved'
           GROUP BY {business_day_sql}
           ORDER BY day ASC""",
        params,
    )


def income_totals_by_type(where_sql: str, params: tuple):
    return pg_fetch(
        f"""SELECT COALESCE(ie.entry_type::text, '') AS type,
                  COALESCE(SUM(ie.amount),0) AS amount,
                  COUNT(*) AS count
           FROM income_entries ie
           {where_sql}
             AND ie.status='approved'
           GROUP BY COALESCE(ie.entry_type::text, '')
           ORDER BY amount DESC""",
        params,
    )


def income_totals_by_model(where_sql: str, params: tuple):
    return pg_fetch(
        f"""SELECT ie.model_id,
                  COALESCE(m.name, '—') AS model_name,
                  m.is_active AS model_is_active,
                  COALESCE(SUM(ie.amount),0) AS amount,
                  COUNT(*) AS count
           FROM income_entries ie
           JOIN models m ON m.id = ie.model_id
           {where_sql}
             AND ie.status='approved'
           GROUP BY ie.model_id, m.name, m.is_active
           ORDER BY amount DESC""",
        params,
    )

def income_standard_totals_by_model(where_sql: str, params: tuple):
    return pg_fetch(
        f"""SELECT ie.model_id,
                  COALESCE(m.name, '—') AS model_name,
                  COALESCE(SUM(ie.amount),0) AS amount,
                  COUNT(*) AS count
           FROM income_entries ie
           JOIN models m ON m.id = ie.model_id
           {where_sql}
             AND ie.status='approved'
             AND ie.entry_type='standard'
           GROUP BY ie.model_id, m.name
           ORDER BY amount DESC""",
        params,
    )


def income_kpi_counts_by_subtype(where_sql: str, params: tuple):
    return pg_fetch(
        f"""SELECT COALESCE(ie.entry_subtype, '') AS subtype,
                  COUNT(*) AS count
           FROM income_entries ie
           {where_sql}
             AND ie.status='approved'
             AND ie.entry_type='kpi'
           GROUP BY COALESCE(ie.entry_subtype, '')
           ORDER BY count DESC, subtype ASC""",
        params,
    )


def income_totals_by_payment_channel(where_sql: str, params: tuple):
    standard_row = pg_one(
        f"""SELECT COALESCE(SUM(ie.amount), 0) AS amount,
                  COUNT(*) AS count
           FROM income_entries ie
           {where_sql}
             AND ie.status='approved'
             AND ie.entry_type='standard'""",
        params,
    ) or {}
    alt_rows = pg_fetch(
        f"""SELECT LOWER(
                   COALESCE(
                       NULLIF(TRIM(ie.meta_json->'requisite'->>'payment_type'), ''),
                       NULLIF(TRIM(ie.entry_subtype), ''),
                       'alt'
                   )
               ) AS channel_key,
               COALESCE(
                   NULLIF(TRIM(ie.meta_json->'requisite'->>'network'), ''),
                   NULLIF(TRIM(ie.meta_json->'requisite'->>'title'), ''),
                   NULLIF(TRIM(ie.entry_subtype), ''),
                   'Alt'
               ) AS label,
               COALESCE(SUM(ie.amount), 0) AS amount,
               COUNT(*) AS count
           FROM income_entries ie
           {where_sql}
             AND ie.status='approved'
             AND ie.entry_type='alt'
           GROUP BY 1, 2
           ORDER BY amount DESC, label ASC""",
        params,
    )
    rows = []
    standard_amount = float(standard_row.get("amount") or 0)
    if standard_amount > 0 or int(standard_row.get("count") or 0) > 0:
        rows.append(
            {
                "channel_key": "standard",
                "label": "OnlyFans",
                "amount": standard_amount,
                "count": int(standard_row.get("count") or 0),
            }
        )
    for row in alt_rows or []:
        amount = float(row.get("amount") or 0)
        if amount <= 0 and int(row.get("count") or 0) <= 0:
            continue
        rows.append(
            {
                "channel_key": str(row.get("channel_key") or "alt"),
                "label": str(row.get("label") or "Alt"),
                "amount": amount,
                "count": int(row.get("count") or 0),
            }
        )
    return rows


def income_operator_daily_breakdown(date_from: str, date_to: str):
    start_ts, end_ts = inclusive_date_range_bounds(date_from, date_to)
    ts_clause = (
        "COALESCE(ie.occurred_at, ie.created_at) >= %s "
        "AND COALESCE(ie.occurred_at, ie.created_at) < %s"
    )
    return pg_fetch(
        f"""WITH day_income AS (
             SELECT ie.operator_id,
                    COALESCE(SUM(ie.amount), 0) AS amount,
                    COALESCE(SUM(CASE WHEN ie.entry_type='standard' THEN ie.amount ELSE 0 END), 0) AS standard_amount,
                    COALESCE(SUM(CASE WHEN ie.entry_type='alt' THEN ie.amount ELSE 0 END), 0) AS alt_amount
             FROM income_entries ie
             WHERE ie.status='approved'
               AND ie.operator_id IS NOT NULL
               AND {ts_clause}
             GROUP BY ie.operator_id
             HAVING COALESCE(SUM(ie.amount), 0) > 0
           ),
           alt_ranked AS (
             SELECT ie.operator_id,
                    COALESCE(
                        NULLIF(TRIM(ie.meta_json->'requisite'->>'network'), ''),
                        NULLIF(TRIM(ie.meta_json->'requisite'->>'title'), ''),
                        NULLIF(TRIM(ie.entry_subtype), ''),
                        'Crypto'
                    ) AS alt_label,
                    SUM(ie.amount) AS alt_sum,
                    ROW_NUMBER() OVER (
                        PARTITION BY ie.operator_id
                        ORDER BY SUM(ie.amount) DESC
                    ) AS rn
             FROM income_entries ie
             WHERE ie.status='approved'
               AND ie.entry_type='alt'
               AND {ts_clause}
             GROUP BY ie.operator_id, 2
           ),
           top_alt AS (
             SELECT operator_id, alt_label
             FROM alt_ranked
             WHERE rn = 1
           )
           SELECT o.id AS operator_id,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS operator_name,
                  o.is_active AS operator_is_active,
                  COALESCE(u.photo_url, '') AS photo_url,
                  COALESCE(NULLIF(TRIM(o.avatar_color), ''), NULLIF(TRIM(u.avatar_color), ''), '#6366f1') AS avatar_color,
                  di.amount,
                  di.standard_amount,
                  di.alt_amount,
                  ta.alt_label
           FROM day_income di
           JOIN operators o ON o.id = di.operator_id
           LEFT JOIN app_users u ON u.id = o.user_id
           LEFT JOIN top_alt ta ON ta.operator_id = di.operator_id
           ORDER BY di.amount DESC, operator_name ASC""",
        (start_ts, end_ts, start_ts, end_ts),
    )


def expense_totals(where_sql: str, params: tuple):
    return pg_one(
        f"""SELECT COALESCE(SUM(amount),0) AS total_amount,
                  COALESCE(SUM(amount) FILTER (WHERE expense_type='Реклама'),0) AS ad_amount,
                  COUNT(*) AS count
           FROM miniapp_expenses
           {where_sql}""",
        params,
    )


def list_expenses(where_sql: str, params: tuple):
    # Item 17: model_group_id/model_group_name = the model (person) the expense belongs to: set on the
    # expense, or the group of the page named in model_name (expenses made before groups existed).
    return pg_fetch(
        f"""SELECT e.id,
                   e.amount,
                   e.expense_type,
                   e.social_source,
                   e.model_name,
                   e.comment,
                   e.occurred_at,
                   e.created_at,
                   grp.id::text AS model_group_id,
                   grp.name AS model_group_name
            FROM (SELECT * FROM miniapp_expenses {where_sql}) e
            LEFT JOIN LATERAL (
                SELECT ps.group_id FROM models m
                JOIN miniapp_model_page_settings ps ON ps.model_id = m.id
                WHERE e.model_group_id IS NULL AND m.name = e.model_name AND ps.group_id IS NOT NULL
                ORDER BY m.is_active DESC LIMIT 1
            ) page ON true
            LEFT JOIN miniapp_model_groups grp ON grp.id = COALESCE(e.model_group_id, page.group_id)
            ORDER BY e.occurred_at DESC, e.created_at DESC
            LIMIT 1000""",
        params,
    )


def delete_expense(expense_id: str):
    return pg_exec("DELETE FROM miniapp_expenses WHERE id=%s RETURNING id", (expense_id,))


def get_expense(expense_id: str):
    return pg_one(
        """SELECT id, amount, expense_type, social_source, model_name, comment, occurred_at, created_at
           FROM miniapp_expenses WHERE id=%s""",
        (expense_id,),
    )


def create_expense(
    expense_id: str,
    amount: float,
    expense_type: str,
    social: str | None,
    model_name: str | None,
    comment: str | None,
    occurred_at: str | None,
    created_by_user_id: str,
    model_group_id: str | None = None,
):
    return pg_exec(
        """INSERT INTO miniapp_expenses
           (id, amount, expense_type, social_source, model_name, comment, occurred_at, created_by_user_id,
            model_group_id)
           VALUES (%s, %s, %s, %s, %s, %s, COALESCE(%s::date::timestamptz, now()), %s, %s::uuid)
           RETURNING id,
                     amount,
                     expense_type,
                     social_source,
                     model_name,
                     comment,
                     occurred_at,
                     created_at""",
        (expense_id, amount, expense_type, social, model_name, comment, occurred_at, created_by_user_id,
         model_group_id),
    )


def get_active_model_by_name(model_name: str):
    return pg_one("SELECT * FROM models WHERE name = %s AND is_active = true", (model_name,))


def has_open_shift(operator_id: str):
    return pg_one(
        "SELECT 1 FROM shift_sessions WHERE operator_id=%s AND status='opened' LIMIT 1",
        (operator_id,),
    )


def get_active_payment_requisite(requisite_id: str):
    return pg_one(
        """SELECT *
           FROM miniapp_payment_requisites
           WHERE id=%s AND is_active=true""",
        (requisite_id,),
    )


def get_matching_active_payment_requisite(entry_subtype: str, crypto_network: str):
    return pg_one(
        """SELECT id
           FROM miniapp_payment_requisites
           WHERE is_active=true
             AND (
               (payment_type='paypal' AND %s='PayPal')
               OR (payment_type='card' AND %s='Карта')
               OR (payment_type='crypto' AND network=%s)
             )
           LIMIT 1""",
        (entry_subtype, entry_subtype, crypto_network),
    )


def find_recent_duplicate_income(
    operator_id: str,
    model_id: str,
    entry_type: str,
    entry_subtype: str,
    amount: float,
    status: str,
):
    return pg_one(
        """SELECT *
           FROM income_entries
           WHERE operator_id=%s
             AND model_id=%s
             AND entry_type=%s
             AND COALESCE(entry_subtype,'')=%s
             AND amount=%s
             AND status=%s
             AND created_at >= (now() - interval '20 seconds')
           ORDER BY created_at DESC
           LIMIT 1""",
        (operator_id, model_id, entry_type, entry_subtype or "", amount, status),
    )


def get_new_admin_notification_for_income(entry_id: str):
    return pg_one(
        """SELECT id
           FROM admin_notifications
           WHERE related_entity_type='income_entry'
             AND related_entity_id=%s
             AND status='new'
             AND type='payment_confirmation'
           ORDER BY created_at DESC
           LIMIT 1""",
        (entry_id,),
    )


def insert_admin_income_notification(entry_id: str, operator_id: str, title: str, body: str, payload_json: str, conn=None):
    return pg_exec(
        """INSERT INTO admin_notifications
           (type, related_entity_type, related_entity_id, operator_id,
            status, title, body, payload_json)
           VALUES ('payment_confirmation','income_entry',%s,%s,'new',%s,%s,%s::jsonb)""",
        (entry_id, operator_id, title, body, payload_json),
        conn=conn,
    )


def insert_income_entry(
    operator_id: str,
    model_id: str,
    entry_type: str,
    entry_subtype: str,
    amount: float,
    meta_json: str,
    status: str,
    occurred_at_override,
    conn=None,
):
    return pg_exec(
        """INSERT INTO income_entries
           (operator_id, model_id, entry_type, entry_subtype, amount, meta_json, status, source, occurred_at)
           VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s, 'operator', COALESCE(%s, now()))
           RETURNING *""",
        (operator_id, model_id, entry_type, entry_subtype, amount, meta_json, status, occurred_at_override),
        conn=conn,
    )


def insert_income_event(entry_id: str, actor_user_id: str, event_type: str, comment: str | None = None, conn=None):
    return pg_exec(
        """INSERT INTO income_entry_events (income_entry_id, actor_user_id, event_type, comment)
           VALUES (%s, %s, %s, %s)""",
        (entry_id, actor_user_id, event_type, comment),
        conn=conn,
    )


def get_income_entry(entry_id: str):
    return pg_one("SELECT * FROM income_entries WHERE id = %s", (entry_id,))


def set_income_status(entry_id: str, status: str):
    return pg_exec(
        "UPDATE income_entries SET status=%s, updated_at=now() WHERE id=%s",
        (status, entry_id),
    )


def get_model_name(model_id: str):
    return pg_one("SELECT name FROM models WHERE id=%s", (model_id,))
