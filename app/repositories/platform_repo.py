"""SQL for income platforms (spec item 2): OnlyFans, Fansly, ... managed in Управление → Реквизиты."""

from app.db.pg import pg_exec, pg_fetch, pg_one

SYSTEM_PLATFORM = "OnlyFans"


def list_platforms(include_archived: bool = False, with_counts: bool = False):
    where = "" if include_archived else "WHERE p.archived_at IS NULL"
    counts = ""
    if with_counts:
        # entries of a platform: 'standard' income with its name; OnlyFans = 'standard' with an empty name
        counts = """,
               (SELECT count(*) FROM income_entries ie
                WHERE ie.entry_type = 'standard'
                  AND CASE WHEN lower(p.name) = lower(%s) THEN COALESCE(ie.entry_subtype, '') = ''
                           ELSE ie.entry_subtype = p.name END)::int AS entries_count"""
    return pg_fetch(
        f"""SELECT p.id::text AS id, p.name, p.sort_order, (p.archived_at IS NOT NULL) AS archived,
                   (lower(p.name) = lower(%s)) AS is_system{counts}
            FROM miniapp_platforms p
            {where}
            ORDER BY (lower(p.name) = lower(%s)) DESC, p.sort_order, p.name""",
        (SYSTEM_PLATFORM, SYSTEM_PLATFORM, SYSTEM_PLATFORM) if with_counts else (SYSTEM_PLATFORM, SYSTEM_PLATFORM),
    )


def get_platform(platform_id: str, conn=None):
    return pg_one(
        """SELECT id::text AS id, name, (archived_at IS NOT NULL) AS archived FROM miniapp_platforms
           WHERE id::text = %s FOR UPDATE""",
        (platform_id,),
        conn=conn,
    )


def get_platform_by_name(name: str, conn=None):
    return pg_one(
        """SELECT id::text AS id, name, (archived_at IS NOT NULL) AS archived FROM miniapp_platforms
           WHERE lower(name) = lower(%s)""",
        (name,),
        conn=conn,
    )


def insert_platform(name: str, user_id: str | None, conn=None):
    return pg_exec(
        """INSERT INTO miniapp_platforms (name, sort_order, created_by_user_id)
           VALUES (%s, (SELECT coalesce(max(sort_order), 0) + 1 FROM miniapp_platforms), %s)
           ON CONFLICT (name) DO NOTHING
           RETURNING id::text AS id, name""",
        (name, user_id or None),
        conn=conn,
    )


def rename_platform(platform_id: str, name: str, conn=None):
    pg_exec("UPDATE miniapp_platforms SET name=%s WHERE id::text=%s", (name, platform_id), conn=conn)


def rename_platform_entries(old_name: str, new_name: str, conn=None) -> int:
    row = pg_one(
        """WITH u AS (UPDATE income_entries SET entry_subtype=%s
                      WHERE entry_type='standard' AND entry_subtype=%s RETURNING 1)
           SELECT count(*)::int AS n FROM u""",
        (new_name, old_name),
        conn=conn,
    )
    return int((row or {}).get("n") or 0)


def count_platform_entries(name: str, conn=None) -> int:
    row = pg_one(
        "SELECT count(*)::int AS n FROM income_entries WHERE entry_type='standard' AND entry_subtype=%s",
        (name,),
        conn=conn,
    )
    return int((row or {}).get("n") or 0)


def set_archived(platform_id: str, archived: bool, conn=None):
    pg_exec(
        "UPDATE miniapp_platforms SET archived_at = CASE WHEN %s THEN now() ELSE NULL END WHERE id::text=%s",
        (bool(archived), platform_id),
        conn=conn,
    )


def delete_platform(platform_id: str, conn=None):
    pg_exec("DELETE FROM miniapp_platforms WHERE id::text=%s", (platform_id,), conn=conn)


# ---- Pages of a platform (owner, 2026-12-11): a page belongs to one platform; NULL = OnlyFans (system). ----
def page_platforms():
    """{model_id: platform_id or None} for active pages."""
    rows = pg_fetch(
        """SELECT m.id::text AS model_id, m.name, ps.platform_id::text AS platform_id
           FROM models m LEFT JOIN miniapp_model_page_settings ps ON ps.model_id = m.id
           WHERE m.is_active = true"""
    )
    return rows


def set_page_platform(model_id: str, platform_id: str | None, conn=None):
    pg_exec(
        """INSERT INTO miniapp_model_page_settings (model_id, platform_id, updated_at)
           VALUES (%s, %s, now())
           ON CONFLICT (model_id) DO UPDATE SET platform_id = EXCLUDED.platform_id, updated_at = now()""",
        (model_id, platform_id),
        conn=conn,
    )


def release_platform_pages(platform_id: str, system_id: str | None, conn=None):
    """A deleted/archived platform's pages go back to OnlyFans."""
    pg_exec(
        "UPDATE miniapp_model_page_settings SET platform_id=%s, updated_at=now() WHERE platform_id::text=%s",
        (system_id, platform_id),
        conn=conn,
    )
