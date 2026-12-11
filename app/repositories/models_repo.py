"""Model SQL queries."""

from app.db.pg import pg_exec, pg_fetch, pg_one


def get_models_sorted(include_inactive: bool = False):
    active_where = "" if include_inactive else "WHERE m.is_active = true"
    return pg_fetch(
        f"""SELECT m.*,
                  ps.group_id::text AS group_id,
                  mg.name AS group_name,
                  ps.platform_id::text AS platform_id,
                  COALESCE(inc.total_earned, 0) AS total_earned,
                  COALESCE(inc.standard_earned, 0) AS standard_earned,
                  COALESCE(inc.alt_earned, 0) AS alt_earned,
                  COALESCE(inc.kpi_count, 0) AS kpi_count
           FROM models m
           LEFT JOIN (
             SELECT ie.model_id,
                    COALESCE(SUM(CASE WHEN ie.entry_type IN ('standard','alt') AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS total_earned,
                    COALESCE(SUM(CASE WHEN ie.entry_type='standard' AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS standard_earned,
                    COALESCE(SUM(CASE WHEN ie.entry_type='alt' AND ie.status='approved' THEN ie.amount ELSE 0 END), 0) AS alt_earned,
                    COUNT(*) FILTER (WHERE ie.entry_type='kpi' AND ie.status='approved') AS kpi_count
             FROM income_entries ie
             GROUP BY ie.model_id
           ) inc ON inc.model_id = m.id
           LEFT JOIN miniapp_model_page_settings ps ON ps.model_id = m.id
           LEFT JOIN miniapp_model_groups mg ON mg.id = ps.group_id
           {active_where}
           ORDER BY m.name ASC"""
    )


def insert_model(name: str, joined_at: str, telegram_contact: str, other_contact: str, note: str):
    return pg_exec(
        """INSERT INTO models (name, joined_at, telegram_contact, other_contact, note, is_active)
           VALUES (%s,%s,%s,%s,%s,true)
           ON CONFLICT (name) DO UPDATE SET is_active=true, updated_at=now()
           RETURNING *""",
        (name, joined_at, telegram_contact, other_contact, note),
    )


def update_model_dynamic(model_id: str, fields_sql: str, vals: list):
    return pg_exec(
        f"UPDATE models SET {fields_sql}, updated_at=now() WHERE id=%s RETURNING *",
        vals + [model_id],
    )


def deactivate_model(model_id: str):
    return pg_exec(
        "UPDATE models SET is_active=false, updated_at=now() WHERE id=%s RETURNING *",
        (model_id,),
    )


# ---- Spec items 2 + 17: platforms, model groups (person), page settings ----

def list_model_groups():
    return pg_fetch("SELECT id::text AS id, name FROM miniapp_model_groups ORDER BY name")


def get_model_group(group_id: str, conn=None):
    return pg_one("SELECT id::text AS id, name, payout_percent::float AS payout_percent "
                  "FROM miniapp_model_groups WHERE id::text=%s", (group_id,), conn=conn)


def get_model_group_by_name(name: str, conn=None):
    return pg_one("SELECT id::text AS id, name FROM miniapp_model_groups WHERE lower(name)=lower(%s)", (name,), conn=conn)


def insert_model_group(name: str, user_id: str | None, conn=None):
    return pg_exec(
        """INSERT INTO miniapp_model_groups (name, created_by_user_id) VALUES (%s, %s)
           ON CONFLICT (name) DO NOTHING
           RETURNING id::text AS id, name""",
        (name, user_id),
        conn=conn,
    )


def rename_model_group(group_id: str, name: str, conn=None):
    pg_exec("UPDATE miniapp_model_groups SET name=%s, updated_at=now() WHERE id::text=%s", (name, group_id), conn=conn)


def delete_empty_model_groups(conn=None):
    pg_exec(
        """DELETE FROM miniapp_model_groups g
           WHERE NOT EXISTS (SELECT 1 FROM miniapp_model_page_settings s WHERE s.group_id = g.id)""",
        conn=conn,
    )


def list_model_groups_with_members():
    return pg_fetch(
        """SELECT g.id::text AS id, g.name, g.payout_percent::float AS payout_percent,
                  COALESCE(json_agg(json_build_object('id', m.id::text, 'name', m.name, 'is_active', m.is_active,
                                                      'payout_percent', ps.payout_percent::float)
                                    ORDER BY m.name) FILTER (WHERE m.id IS NOT NULL), '[]') AS models
           FROM miniapp_model_groups g
           LEFT JOIN miniapp_model_page_settings s ON s.group_id = g.id
           LEFT JOIN models m ON m.id = s.model_id
           LEFT JOIN miniapp_model_payout_settings ps ON ps.model_id = m.id
           GROUP BY g.id, g.name, g.payout_percent
           ORDER BY g.name"""
    )


def get_models_group_info(model_ids, conn=None):
    """Current group of each given model: [{model_id, model_name, group_id, group_name}]."""
    return pg_fetch(
        """SELECT m.id::text AS model_id, m.name AS model_name, s.group_id::text AS group_id, g.name AS group_name
           FROM models m
           LEFT JOIN miniapp_model_page_settings s ON s.model_id = m.id
           LEFT JOIN miniapp_model_groups g ON g.id = s.group_id
           WHERE m.id::text = ANY(%s)""",
        (list(model_ids),),
        conn=conn,
    )


def group_member_ids(group_id: str, conn=None):
    return [r["model_id"] for r in pg_fetch(
        "SELECT model_id::text AS model_id FROM miniapp_model_page_settings WHERE group_id::text=%s",
        (group_id,), conn=conn)]


def set_model_group(model_id: str, group_id: str | None, conn=None):
    pg_exec(
        """INSERT INTO miniapp_model_page_settings (model_id, group_id, updated_at)
           VALUES (%s::uuid, %s::uuid, now())
           ON CONFLICT (model_id) DO UPDATE SET group_id = EXCLUDED.group_id, updated_at = now()""",
        (model_id, group_id or None),
        conn=conn,
    )


def delete_model_group(group_id: str, conn=None):
    pg_exec("UPDATE miniapp_model_page_settings SET group_id=NULL, updated_at=now() WHERE group_id::text=%s", (group_id,), conn=conn)
    pg_exec("DELETE FROM miniapp_model_groups WHERE id::text=%s", (group_id,), conn=conn)


def set_model_group_percent(group_id: str, pct: float | None, conn=None):
    pg_exec("UPDATE miniapp_model_groups SET payout_percent=%s, updated_at=now() WHERE id::text=%s",
            (pct, group_id), conn=conn)


def get_models_payout_percent(model_ids, conn=None) -> dict:
    rows = pg_fetch(
        """SELECT model_id::text AS model_id, payout_percent::float AS pct
           FROM miniapp_model_payout_settings WHERE model_id::text = ANY(%s)""",
        (list(model_ids),), conn=conn)
    return {r["model_id"]: r["pct"] for r in rows}


def set_model_payout_percent(model_id: str, pct: float, user_id: str | None, conn=None):
    """Same row the per-page % sheet writes (payroll_repo.upsert_model_payout_percent), inside conn."""
    pg_exec(
        """INSERT INTO miniapp_model_payout_settings
           (model_id, payout_percent, updated_by_user_id, updated_at, created_at)
           VALUES (%s,%s,%s,now(),now())
           ON CONFLICT (model_id) DO UPDATE SET
             payout_percent=EXCLUDED.payout_percent,
             updated_by_user_id=EXCLUDED.updated_by_user_id,
             updated_at=now()""",
        (model_id, pct, user_id), conn=conn)


def rename_group_expenses(group_id: str, new_name: str, conn=None):
    pg_exec("UPDATE miniapp_expenses SET model_name=%s, updated_at=now() WHERE model_group_id::text=%s",
            (new_name, group_id), conn=conn)


def all_models_payout_percent() -> dict:
    rows = pg_fetch("SELECT model_id::text AS model_id, payout_percent::float AS pct FROM miniapp_model_payout_settings")
    return {r["model_id"]: r["pct"] for r in rows}
