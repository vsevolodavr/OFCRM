"""Payroll-related SQL queries."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def list_operator_payout_rows(operator_id: str, limit: int):
    return pg_fetch(
        """SELECT *
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
           ORDER BY period_to DESC, created_at DESC
           LIMIT %s""",
        (operator_id, int(limit)),
    )


def get_last_operator_payout(operator_id: str):
    return pg_one(
        """SELECT *
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
           ORDER BY period_to DESC, created_at DESC
           LIMIT 1""",
        (operator_id,),
    )


def get_operator_pending_summary(operator_id: str):
    return pg_one(
        """SELECT COUNT(*) AS c, COALESCE(SUM(total_amount),0) AS total
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
             AND COALESCE(payload_json->>'status','pending')='pending'""",
        (operator_id,),
    )


def lock_operator_payout_by_id(payout_id: str, operator_id: str, conn):
    return pg_one(
        """SELECT * FROM miniapp_operator_payouts
           WHERE id=%s AND operator_id=%s FOR UPDATE""",
        (payout_id, operator_id),
        conn=conn,
    )


def lock_first_pending_operator_payout(operator_id: str, conn):
    return pg_one(
        """SELECT * FROM miniapp_operator_payouts
           WHERE operator_id=%s
             AND COALESCE(payload_json->>'status','pending')='pending'
           ORDER BY period_to ASC
           LIMIT 1 FOR UPDATE""",
        (operator_id,),
        conn=conn,
    )


def mark_operator_payout_paid(payout_id: str, user_id: str, payload_json: str, conn):
    return pg_exec(
        """UPDATE miniapp_operator_payouts
           SET created_by_user_id=%s,
               payload_json=%s::jsonb
           WHERE id=%s
           RETURNING *""",
        (user_id, payload_json, payout_id),
        conn=conn,
    )


def list_active_models():
    return pg_fetch("SELECT * FROM models WHERE is_active=true ORDER BY name ASC")


def get_last_model_payout(model_id: str):
    return pg_one(
        """SELECT *
           FROM miniapp_model_payouts
           WHERE model_id=%s
           ORDER BY period_to DESC, created_at DESC
           LIMIT 1""",
        (model_id,),
    )


def get_model_pending_summary(model_id: str):
    return pg_one(
        """SELECT COUNT(*) AS c, COALESCE(SUM(total_amount),0) AS total
           FROM miniapp_model_payouts
           WHERE model_id=%s
             AND COALESCE(payload_json->>'status','pending')='pending'""",
        (model_id,),
    )


def upsert_model_payout_percent(model_id: str, pct: float, user_id: str):
    return pg_exec(
        """INSERT INTO miniapp_model_payout_settings
           (model_id, payout_percent, updated_by_user_id, updated_at, created_at)
           VALUES (%s,%s,%s,now(),now())
           ON CONFLICT (model_id) DO UPDATE SET
             payout_percent=EXCLUDED.payout_percent,
             updated_by_user_id=EXCLUDED.updated_by_user_id,
             updated_at=now()
           RETURNING *""",
        (model_id, pct, user_id),
    )


def list_operator_model_payout_settings(operator_id: str | None = None):
    where = ""
    params = []
    if operator_id:
        where = "WHERE s.operator_id=%s"
        params.append(operator_id)
    return pg_fetch(
        f"""SELECT s.*, o.display_name AS operator_name, m.name AS model_name
            FROM miniapp_operator_model_payout_settings s
            LEFT JOIN operators o ON o.id=s.operator_id
            LEFT JOIN models m ON m.id=s.model_id
            {where}
            ORDER BY operator_name NULLS LAST, model_name NULLS LAST""",
        tuple(params),
    )


def upsert_operator_model_payout_percent(operator_id: str, model_id: str, pct: float, user_id: str):
    return pg_exec(
        """INSERT INTO miniapp_operator_model_payout_settings
           (operator_id, model_id, payout_percent, updated_by_user_id, updated_at, created_at)
           VALUES (%s,%s,%s,%s,now(),now())
           ON CONFLICT (operator_id, model_id) DO UPDATE SET
             payout_percent=EXCLUDED.payout_percent,
             updated_by_user_id=EXCLUDED.updated_by_user_id,
             updated_at=now()
           RETURNING *""",
        (operator_id, model_id, pct, user_id),
    )


def list_operator_revenue_by_model(operator_id: str, date_from, date_to):
    return pg_fetch(
        """SELECT ie.model_id,
                  COALESCE(SUM(ie.amount),0) AS revenue,
                  MAX(s.payout_percent) AS payout_percent
           FROM income_entries ie
           LEFT JOIN miniapp_operator_model_payout_settings s
             ON s.operator_id=ie.operator_id AND s.model_id=ie.model_id
           WHERE ie.operator_id=%s
             AND ie.status='approved'
             AND ie.entry_type IN ('standard','alt')
             AND ie.occurred_at BETWEEN %s AND %s
           GROUP BY ie.model_id
           ORDER BY revenue DESC""",
        (operator_id, date_from, date_to),
    )


def list_model_payout_rows(model_id: str, limit: int):
    return pg_fetch(
        """SELECT *
           FROM miniapp_model_payouts
           WHERE model_id=%s
           ORDER BY period_to DESC, created_at DESC
           LIMIT %s""",
        (model_id, int(limit)),
    )


def lock_model_payout_by_id(payout_id: str, model_id: str, conn):
    return pg_one(
        """SELECT * FROM miniapp_model_payouts
           WHERE id=%s AND model_id=%s FOR UPDATE""",
        (payout_id, model_id),
        conn=conn,
    )


def lock_first_pending_model_payout(model_id: str, conn):
    return pg_one(
        """SELECT * FROM miniapp_model_payouts
           WHERE model_id=%s
             AND COALESCE(payload_json->>'status','pending')='pending'
           ORDER BY period_to ASC
           LIMIT 1 FOR UPDATE""",
        (model_id,),
        conn=conn,
    )


def mark_model_payout_paid(payout_id: str, user_id: str, payload_json: str, conn):
    return pg_exec(
        """UPDATE miniapp_model_payouts
           SET created_by_user_id=%s,
               payload_json=%s::jsonb
           WHERE id=%s
           RETURNING *""",
        (user_id, payload_json, payout_id),
        conn=conn,
    )
