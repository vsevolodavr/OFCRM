"""SQL for the money settings log (spec item 26)."""

from app.db.pg import pg_exec, pg_fetch


def insert_entry(setting: str, subject: str, before: str, after: str, user_id: str | None, conn=None):
    pg_exec(
        """INSERT INTO miniapp_settings_log (setting, subject, before_value, after_value, user_id)
           VALUES (%s, %s, %s, %s, %s)""",
        (setting, subject, before, after, user_id or None),
        conn=conn,
    )


def list_entries(setting_prefix: str = "", user_id: str = "", limit: int = 300):
    where, params = [], []
    if setting_prefix:
        where.append("l.setting LIKE %s")
        params.append(setting_prefix + "%")
    if user_id:
        where.append("l.user_id::text = %s")
        params.append(user_id)
    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    return pg_fetch(
        f"""SELECT l.id::text AS id, l.setting, l.subject, l.before_value, l.after_value,
                   l.user_id::text AS user_id, u.display_name AS user_name, l.created_at
            FROM miniapp_settings_log l
            LEFT JOIN app_users u ON u.id = l.user_id
            {where_sql}
            ORDER BY l.created_at DESC
            LIMIT %s""",
        (*params, int(limit)),
    )


def list_authors():
    return pg_fetch(
        """SELECT DISTINCT l.user_id::text AS id, u.display_name AS name
           FROM miniapp_settings_log l JOIN app_users u ON u.id = l.user_id
           ORDER BY 2"""
    )
