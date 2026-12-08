"""Model SQL queries."""

from app.db.pg import pg_exec, pg_fetch


def get_models_sorted(include_inactive: bool = False):
    active_where = "" if include_inactive else "WHERE m.is_active = true"
    return pg_fetch(
        f"""SELECT m.*,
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
