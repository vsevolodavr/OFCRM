from __future__ import annotations

from app.db.pg import pg_exec, pg_one


def get_meta_value(key: str, default: str | None = None) -> str | None:
    row = pg_one("SELECT value FROM miniapp_schema_meta WHERE key=%s", (str(key),))
    if not row:
        return default
    value = row.get("value")
    return str(value) if value is not None else default


def upsert_meta_value(key: str, value: str):
    return pg_exec(
        """INSERT INTO miniapp_schema_meta (key, value, updated_at)
           VALUES (%s, %s, now())
           ON CONFLICT (key) DO UPDATE
           SET value=EXCLUDED.value,
               updated_at=now()
           RETURNING key, value, updated_at""",
        (str(key), str(value)),
    )
