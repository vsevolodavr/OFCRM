"""Payment requisites SQL queries."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def get_payment_requisites(include_inactive: bool):
    where = "" if include_inactive else "WHERE is_active=true"
    return pg_fetch(
        f"""SELECT *
            FROM miniapp_payment_requisites
            {where}
            ORDER BY payment_type, network, sort_order, created_at"""
    )


def get_payment_requisites_version():
    return pg_one(
        """SELECT COALESCE(MAX(updated_at), now()) AS version
           FROM miniapp_payment_requisites"""
    )


def insert_payment_requisite(
    req_id: str,
    payment_type: str,
    network: str,
    title: str,
    value: str,
    note: str,
    limit_amount,
    limit_note: str,
    sort_order: int,
    user_id: str,
):
    return pg_exec(
        """INSERT INTO miniapp_payment_requisites
           (id, payment_type, network, title, value, note, limit_amount, limit_note, sort_order, created_by_user_id, updated_by_user_id)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           RETURNING *""",
        (req_id, payment_type, network, title, value, note, limit_amount, limit_note, sort_order, user_id, user_id),
    )


def get_payment_requisite_by_id(req_id: str):
    return pg_one("SELECT * FROM miniapp_payment_requisites WHERE id=%s", (req_id,))


def update_payment_requisite(
    req_id: str,
    payment_type: str,
    network: str,
    title: str,
    value: str,
    note: str,
    limit_amount,
    limit_note: str,
    is_active: bool,
    sort_order: int,
    user_id: str,
):
    return pg_exec(
        """UPDATE miniapp_payment_requisites
           SET payment_type=%s, network=%s, title=%s, value=%s, note=%s,
               limit_amount=%s, limit_note=%s,
               is_active=%s, sort_order=%s, updated_by_user_id=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (payment_type, network, title, value, note, limit_amount, limit_note, is_active, sort_order, user_id, req_id),
    )


def deactivate_payment_requisite(req_id: str, user_id: str):
    return pg_exec(
        """UPDATE miniapp_payment_requisites
           SET is_active=false, updated_by_user_id=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (user_id, req_id),
    )
