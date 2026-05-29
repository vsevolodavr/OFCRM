"""KPI income subtypes catalog (operator picker + admin CRUD)."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def list_kpi_subtypes(include_inactive: bool = False):
    where = "" if include_inactive else "WHERE is_active=true"
    return pg_fetch(
        f"""SELECT *
            FROM miniapp_kpi_subtypes
            {where}
            ORDER BY sort_order, label, created_at"""
    )


def get_kpi_subtype_by_id(subtype_id: str):
    return pg_one("SELECT * FROM miniapp_kpi_subtypes WHERE id=%s", (subtype_id,))


def get_kpi_subtype_by_external_id(external_id: str):
    return pg_one(
        "SELECT * FROM miniapp_kpi_subtypes WHERE external_id=%s LIMIT 1",
        (external_id,),
    )


def insert_kpi_subtype(
    subtype_id: str,
    external_id: str,
    label: str,
    icon: str,
    sort_order: int,
):
    return pg_exec(
        """INSERT INTO miniapp_kpi_subtypes
           (id, external_id, label, icon, sort_order, is_active)
           VALUES (%s,%s,%s,%s,%s,true)
           RETURNING *""",
        (subtype_id, external_id, label, icon, sort_order),
    )


def update_kpi_subtype(
    subtype_id: str,
    label: str,
    icon: str,
    sort_order: int,
    is_active: bool,
    external_id: str | None = None,
):
    if external_id is not None:
        return pg_exec(
            """UPDATE miniapp_kpi_subtypes
               SET label=%s, icon=%s, sort_order=%s, is_active=%s, external_id=%s, updated_at=now()
               WHERE id=%s
               RETURNING *""",
            (label, icon, sort_order, is_active, external_id, subtype_id),
        )
    return pg_exec(
        """UPDATE miniapp_kpi_subtypes
           SET label=%s, icon=%s, sort_order=%s, is_active=%s, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (label, icon, sort_order, is_active, subtype_id),
    )


def deactivate_kpi_subtype(subtype_id: str):
    return pg_exec(
        """UPDATE miniapp_kpi_subtypes
           SET is_active=false, updated_at=now()
           WHERE id=%s
           RETURNING *""",
        (subtype_id,),
    )
