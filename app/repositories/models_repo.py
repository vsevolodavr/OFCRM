"""Model SQL queries."""

from app.db.pg import pg_exec, pg_fetch


def get_models_sorted():
    return pg_fetch(
        """SELECT *
           FROM models
           ORDER BY is_active DESC, name ASC"""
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
