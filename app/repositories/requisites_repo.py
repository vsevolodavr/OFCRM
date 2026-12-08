"""Payment requisites and group tree SQL queries."""

from app.db.pg import pg_exec, pg_fetch, pg_one

BUCKETS = ("onlyfans", "kpi", "crypto")


def list_requisite_groups(include_inactive: bool = False):
    where = "" if include_inactive else "WHERE is_active=true"
    return pg_fetch(
        f"""SELECT *
            FROM miniapp_requisite_groups
            {where}
            ORDER BY bucket, sort_order, name, created_at"""
    )


def get_requisite_group_by_id(group_id: str):
    return pg_one("SELECT * FROM miniapp_requisite_groups WHERE id=%s", (group_id,))


def insert_requisite_group(
    group_id: str,
    bucket: str,
    parent_id: str | None,
    name: str,
    sort_order: int,
    match_kind: str | None,
    match_value: str,
):
    return pg_exec(
        """INSERT INTO miniapp_requisite_groups
           (id, bucket, parent_id, name, sort_order, is_active, match_kind, match_value)
           VALUES (%s,%s,%s,%s,%s,true,%s,%s)
           RETURNING *""",
        (group_id, bucket, parent_id, name, sort_order, match_kind, match_value or ""),
    )


def update_requisite_group(
    group_id: str,
    name: str,
    sort_order: int,
    is_active: bool,
    match_kind: str | None,
    match_value: str,
):
    return pg_exec(
        """UPDATE miniapp_requisite_groups
           SET name=%s, sort_order=%s, is_active=%s, match_kind=%s, match_value=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (name, sort_order, is_active, match_kind, match_value or "", group_id),
    )


def update_payment_requisites_network_for_group(group_id: str, network: str):
    pg_exec(
        """UPDATE miniapp_payment_requisites
           SET network=%s, updated_at=now()
           WHERE group_id=%s AND payment_type='crypto'""",
        (network, group_id),
    )


def deactivate_requisite_group(group_id: str):
    return pg_exec(
        """UPDATE miniapp_requisite_groups
           SET is_active=false, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (group_id,),
    )


def reactivate_requisite_group(group_id: str):
    return pg_exec(
        """UPDATE miniapp_requisite_groups
           SET is_active=true, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (group_id,),
    )


def reactivate_payment_requisite(req_id: str, user_id: str):
    return pg_exec(
        """UPDATE miniapp_payment_requisites
           SET is_active=true, updated_by_user_id=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (user_id, req_id),
    )


def count_active_group_children_detail(group_id: str) -> dict:
    row = pg_one(
        """SELECT
             (SELECT COUNT(*) FROM miniapp_requisite_groups WHERE parent_id=%s AND is_active=true) AS child_groups,
             (SELECT COUNT(*) FROM miniapp_payment_requisites WHERE group_id=%s AND is_active=true) AS child_reqs""",
        (group_id, group_id),
    )
    if not row:
        return {"child_groups": 0, "child_reqs": 0, "total": 0}
    cg = int(row.get("child_groups") or 0)
    cr = int(row.get("child_reqs") or 0)
    return {"child_groups": cg, "child_reqs": cr, "total": cg + cr}


def deactivate_requisite_group_cascade(group_id: str, user_id: str | None = None):
    child_groups = pg_fetch(
        "SELECT id FROM miniapp_requisite_groups WHERE parent_id=%s AND is_active=true",
        (group_id,),
    )
    for row in child_groups:
        deactivate_requisite_group_cascade(str(row["id"]), user_id)
    if user_id:
        pg_exec(
            """UPDATE miniapp_payment_requisites
               SET is_active=false, updated_by_user_id=%s, updated_at=now()
               WHERE group_id=%s AND is_active=true""",
            (user_id, group_id),
        )
    else:
        pg_exec(
            """UPDATE miniapp_payment_requisites
               SET is_active=false, updated_at=now()
               WHERE group_id=%s AND is_active=true""",
            (group_id,),
        )
    return deactivate_requisite_group(group_id)


def count_active_group_children(group_id: str) -> int:
    row = pg_one(
        """SELECT
             (SELECT COUNT(*) FROM miniapp_requisite_groups WHERE parent_id=%s AND is_active=true) AS child_groups,
             (SELECT COUNT(*) FROM miniapp_payment_requisites WHERE group_id=%s AND is_active=true) AS child_reqs""",
        (group_id, group_id),
    )
    if not row:
        return 0
    return int(row.get("child_groups") or 0) + int(row.get("child_reqs") or 0)


def get_payment_requisites(include_inactive: bool):
    where = "" if include_inactive else "WHERE r.is_active=true"
    return pg_fetch(
        f"""SELECT r.*, g.bucket AS group_bucket, g.name AS group_name, g.parent_id AS group_parent_id,
                   g.match_kind AS group_match_kind, g.match_value AS group_match_value
            FROM miniapp_payment_requisites r
            LEFT JOIN miniapp_requisite_groups g ON g.id=r.group_id
            {where}
            ORDER BY g.bucket, g.sort_order, r.sort_order, r.created_at"""
    )


def get_payment_requisites_version():
    return pg_one(
        """SELECT GREATEST(
             COALESCE((SELECT MAX(updated_at) FROM miniapp_payment_requisites), 'epoch'::timestamptz),
             COALESCE((SELECT MAX(updated_at) FROM miniapp_requisite_groups), 'epoch'::timestamptz)
           ) AS version"""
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
    group_id: str | None,
    user_id: str,
):
    return pg_exec(
        """INSERT INTO miniapp_payment_requisites
           (id, payment_type, network, title, value, note, limit_amount, limit_note, sort_order,
            group_id, created_by_user_id, updated_by_user_id)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
           RETURNING *""",
        (
            req_id,
            payment_type,
            network,
            title,
            value,
            note,
            limit_amount,
            limit_note,
            sort_order,
            group_id,
            user_id,
            user_id,
        ),
    )


def get_payment_requisite_by_id(req_id: str):
    return pg_one(
        """SELECT r.*, g.bucket AS group_bucket, g.name AS group_name, g.match_kind AS group_match_kind,
                  g.match_value AS group_match_value
           FROM miniapp_payment_requisites r
           LEFT JOIN miniapp_requisite_groups g ON g.id=r.group_id
           WHERE r.id=%s""",
        (req_id,),
    )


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
    group_id: str | None,
    user_id: str,
):
    return pg_exec(
        """UPDATE miniapp_payment_requisites
           SET payment_type=%s, network=%s, title=%s, value=%s, note=%s,
               limit_amount=%s, limit_note=%s,
               is_active=%s, sort_order=%s, group_id=%s,
               updated_by_user_id=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (
            payment_type,
            network,
            title,
            value,
            note,
            limit_amount,
            limit_note,
            is_active,
            sort_order,
            group_id,
            user_id,
            req_id,
        ),
    )


def deactivate_payment_requisite(req_id: str, user_id: str):
    return pg_exec(
        """UPDATE miniapp_payment_requisites
           SET is_active=false, updated_by_user_id=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (user_id, req_id),
    )
