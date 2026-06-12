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


def get_operator_period_payout_summary(operator_id: str, period_from, period_to):
    return pg_one(
        """SELECT COUNT(*) AS c,
                  COALESCE(SUM(total_amount),0) AS total,
                  COUNT(*) FILTER (
                    WHERE COALESCE(payload_json->>'status','pending')='pending'
                  ) AS pending_c,
                  COALESCE(SUM(total_amount) FILTER (
                    WHERE COALESCE(payload_json->>'status','pending')='pending'
                  ),0) AS pending_total
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
             AND period_from=%s
             AND period_to=%s""",
        (operator_id, period_from, period_to),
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


def update_operator_payout_amounts(
    payout_id: str,
    base_amount: float,
    bonus_amount: float,
    total_amount: float,
    payload_json: str,
    conn,
):
    return pg_exec(
        """UPDATE miniapp_operator_payouts
           SET base_amount=%s,
               bonus_amount=%s,
               total_amount=%s,
               payload_json=%s::jsonb
           WHERE id=%s
           RETURNING *""",
        (base_amount, bonus_amount, total_amount, payload_json, payout_id),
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


def get_model_period_payout_summary(model_id: str, period_from, period_to):
    return pg_one(
        """SELECT COUNT(*) AS c,
                  COALESCE(SUM(total_amount),0) AS total,
                  COUNT(*) FILTER (
                    WHERE COALESCE(payload_json->>'status','pending')='pending'
                  ) AS pending_c,
                  COALESCE(SUM(total_amount) FILTER (
                    WHERE COALESCE(payload_json->>'status','pending')='pending'
                  ),0) AS pending_total
           FROM miniapp_model_payouts
           WHERE model_id=%s
             AND period_from=%s
             AND period_to=%s""",
        (model_id, period_from, period_to),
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


def list_all_pending_operator_payouts():
    return pg_fetch(
        """SELECT p.*,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS entity_name,
                  o.id AS operator_id
           FROM miniapp_operator_payouts p
           JOIN operators o ON o.id = p.operator_id
           LEFT JOIN app_users u ON u.id = o.user_id
           WHERE o.is_active = true
             AND COALESCE(p.payload_json->>'status', 'pending') = 'pending'
             AND p.total_amount > 0
           ORDER BY p.period_to DESC, entity_name ASC"""
    )


def list_all_pending_model_payouts():
    return pg_fetch(
        """SELECT p.*,
                  m.name AS entity_name,
                  m.id AS model_id
           FROM miniapp_model_payouts p
           JOIN models m ON m.id = p.model_id
           WHERE m.is_active = true
             AND COALESCE(p.payload_json->>'status', 'pending') = 'pending'
             AND p.total_amount > 0
           ORDER BY p.period_to DESC, entity_name ASC"""
    )


def list_operator_payouts_for_period(operator_id: str, period_from, period_to):
    return pg_fetch(
        """SELECT *
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
             AND period_from=%s
             AND period_to=%s
           ORDER BY created_at ASC""",
        (operator_id, period_from, period_to),
    )


def list_model_payouts_for_period(model_id: str, period_from, period_to):
    return pg_fetch(
        """SELECT *
           FROM miniapp_model_payouts
           WHERE model_id=%s
             AND period_from=%s
             AND period_to=%s
           ORDER BY created_at ASC""",
        (model_id, period_from, period_to),
    )


def get_operator_pending_payout_for_period(operator_id: str, period_from, period_to, period_kind: str):
    return pg_one(
        """SELECT *
           FROM miniapp_operator_payouts
           WHERE operator_id=%s
             AND period_from=%s
             AND period_to=%s
             AND COALESCE(payload_json->>'period_kind', 'semimonthly') = %s
             AND COALESCE(payload_json->>'status', 'pending') = 'pending'
           LIMIT 1""",
        (operator_id, period_from, period_to, period_kind),
    )


def get_model_pending_payout_for_period(model_id: str, period_from, period_to, period_kind: str):
    return pg_one(
        """SELECT *
           FROM miniapp_model_payouts
           WHERE model_id=%s
             AND period_from=%s
             AND period_to=%s
             AND COALESCE(payload_json->>'period_kind', 'semimonthly') = %s
             AND COALESCE(payload_json->>'status', 'pending') = 'pending'
           LIMIT 1""",
        (model_id, period_from, period_to, period_kind),
    )


def lock_operator_payout_by_id_only(payout_id: str, conn):
    return pg_one(
        """SELECT * FROM miniapp_operator_payouts
           WHERE id=%s FOR UPDATE""",
        (payout_id,),
        conn=conn,
    )


def lock_model_payout_by_id_only(payout_id: str, conn):
    return pg_one(
        """SELECT * FROM miniapp_model_payouts
           WHERE id=%s FOR UPDATE""",
        (payout_id,),
        conn=conn,
    )


def count_operator_paid_by_early_batch(batch_id: str) -> int:
    row = pg_one(
        """SELECT COUNT(*)::int AS c
           FROM miniapp_operator_payouts
           WHERE payload_json->>'early_batch_id' = %s
             AND COALESCE(payload_json->>'status', 'pending') = 'paid'""",
        (batch_id,),
    )
    return int((row or {}).get("c") or 0)


def count_model_paid_by_early_batch(batch_id: str) -> int:
    row = pg_one(
        """SELECT COUNT(*)::int AS c
           FROM miniapp_model_payouts
           WHERE payload_json->>'early_batch_id' = %s
             AND COALESCE(payload_json->>'status', 'pending') = 'paid'""",
        (batch_id,),
    )
    return int((row or {}).get("c") or 0)


def delete_operator_pending_by_early_batch(batch_id: str, conn=None):
    return pg_fetch(
        """DELETE FROM miniapp_operator_payouts
           WHERE payload_json->>'early_batch_id' = %s
             AND COALESCE(payload_json->>'status', 'pending') = 'pending'
           RETURNING id""",
        (batch_id,),
        conn=conn,
    )


def delete_model_pending_by_early_batch(batch_id: str, conn=None):
    return pg_fetch(
        """DELETE FROM miniapp_model_payouts
           WHERE payload_json->>'early_batch_id' = %s
             AND COALESCE(payload_json->>'status', 'pending') = 'pending'
           RETURNING id""",
        (batch_id,),
        conn=conn,
    )


DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT = 0.20
DEFAULT_MODEL_PAYOUT_PERCENT = 0.25


def seed_operator_model_payout_defaults(
    operator_id: str,
    payout_percent: float = DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT,
    user_id: str | None = None,
):
    """Fill missing operator-model payout rows for all active models."""
    pg_exec(
        """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id, updated_at, created_at)
           SELECT %s, m.id, %s, %s, now(), now()
           FROM models m
           WHERE m.is_active=true
             AND NOT EXISTS (
               SELECT 1
               FROM miniapp_operator_model_payout_settings s
               WHERE s.operator_id=%s AND s.model_id=m.id
             )""",
        (operator_id, payout_percent, user_id, operator_id),
    )


def seed_model_payout_default(
    model_id: str,
    payout_percent: float = DEFAULT_MODEL_PAYOUT_PERCENT,
    user_id: str | None = None,
):
    """Set default model payout percent when the model has no setting yet."""
    pg_exec(
        """INSERT INTO miniapp_model_payout_settings
               (model_id, payout_percent, updated_by_user_id, updated_at, created_at)
           VALUES (%s, %s, %s, now(), now())
           ON CONFLICT (model_id) DO NOTHING""",
        (model_id, payout_percent, user_id),
    )


def seed_operator_model_payout_defaults_for_model(
    model_id: str,
    payout_percent: float = DEFAULT_OPERATOR_MODEL_PAYOUT_PERCENT,
    user_id: str | None = None,
):
    """Fill missing operator-model payout rows for one model across active operators."""
    pg_exec(
        """INSERT INTO miniapp_operator_model_payout_settings
               (operator_id, model_id, payout_percent, updated_by_user_id, updated_at, created_at)
           SELECT o.id, %s, %s, %s, now(), now()
           FROM operators o
           WHERE o.is_active=true
             AND NOT EXISTS (
               SELECT 1
               FROM miniapp_operator_model_payout_settings s
               WHERE s.operator_id=o.id AND s.model_id=%s
             )""",
        (model_id, payout_percent, user_id, model_id),
    )
