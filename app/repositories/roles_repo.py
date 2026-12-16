"""SQL for spec item 27: roles, people holding them, role payouts."""

import json

from app.db.pg import pg_exec, pg_fetch, pg_one

_ROLE_COLS = """r.id::text AS id, r.name, r.pay_type, r.rate, r.percent, r.percent_base, r.percent_base_id,
                r.app_access, r.permissions, r.sort_order, r.created_at, r.updated_at"""


def list_roles():
    return pg_fetch(
        f"""SELECT {_ROLE_COLS},
                   (SELECT count(*) FROM miniapp_role_people p WHERE p.role_id = r.id AND p.is_active) AS people_count
            FROM miniapp_roles r WHERE r.is_active ORDER BY r.sort_order, lower(r.name)"""
    )


def get_role(role_id: str):
    return pg_one(f"SELECT {_ROLE_COLS} FROM miniapp_roles r WHERE r.id::text=%s AND r.is_active", (str(role_id),))


def role_name_taken(name: str, exclude_id: str | None = None) -> bool:
    return bool(pg_one(
        "SELECT 1 AS x FROM miniapp_roles WHERE is_active AND lower(name)=lower(%s) AND id::text<>%s",
        (name, str(exclude_id or "")),
    ))


def insert_role(fields: dict):
    return pg_exec(
        """INSERT INTO miniapp_roles (name, pay_type, rate, percent, percent_base, percent_base_id, app_access, permissions,
                                      sort_order)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s::jsonb, COALESCE((SELECT max(sort_order)+1 FROM miniapp_roles), 0))
           RETURNING id::text AS id""",
        (fields["name"], fields["pay_type"], fields["rate"], fields["percent"], fields["percent_base"],
         fields["percent_base_id"], fields["app_access"], json.dumps(fields["permissions"])),
    )


def update_role(role_id: str, fields: dict):
    return pg_exec(
        """UPDATE miniapp_roles SET name=%s, pay_type=%s, rate=%s, percent=%s, percent_base=%s, percent_base_id=%s,
                  app_access=%s, permissions=%s::jsonb, updated_at=now()
           WHERE id::text=%s AND is_active""",
        (fields["name"], fields["pay_type"], fields["rate"], fields["percent"], fields["percent_base"],
         fields["percent_base_id"], fields["app_access"], json.dumps(fields["permissions"]), str(role_id)),
    )


def deactivate_role(role_id: str):
    pg_exec("UPDATE miniapp_role_people SET role_id=NULL, updated_at=now() WHERE role_id::text=%s", (str(role_id),))
    return pg_exec("UPDATE miniapp_roles SET is_active=false, updated_at=now() WHERE id::text=%s", (str(role_id),))


_PERSON_COLS = """p.id::text AS id, p.role_id::text AS role_id, p.user_id::text AS user_id,
                  COALESCE(NULLIF(u.display_name,''), p.name) AS name,
                  COALESCE(NULLIF(u.username,''), p.telegram_username) AS telegram_username,
                  u.telegram_id, u.role AS user_role, p.requisites, p.note, p.created_at"""


def list_people():
    return pg_fetch(
        f"""SELECT {_PERSON_COLS} FROM miniapp_role_people p
            LEFT JOIN app_users u ON u.id = p.user_id
            WHERE p.is_active ORDER BY p.created_at"""
    )


def get_person(person_id: str):
    return pg_one(
        f"""SELECT {_PERSON_COLS} FROM miniapp_role_people p LEFT JOIN app_users u ON u.id = p.user_id
            WHERE p.id::text=%s AND p.is_active""",
        (str(person_id),),
    )


def get_person_by_user(user_id: str):
    return pg_one(
        f"""SELECT {_PERSON_COLS} FROM miniapp_role_people p LEFT JOIN app_users u ON u.id = p.user_id
            WHERE p.user_id::text=%s AND p.is_active""",
        (str(user_id),),
    )


def insert_person(role_id, user_id, name, username, requisites, note):
    return pg_exec(
        """INSERT INTO miniapp_role_people (role_id, user_id, name, telegram_username, requisites, note)
           VALUES (%s,%s,%s,%s,%s,%s) RETURNING id::text AS id""",
        (role_id or None, user_id or None, name, username, requisites, note),
    )


def update_person(person_id: str, fields: dict):
    sets = ", ".join(f"{k}=%s" for k in fields)
    return pg_exec(
        f"UPDATE miniapp_role_people SET {sets}, updated_at=now() WHERE id::text=%s AND is_active",
        list(fields.values()) + [str(person_id)],
    )


def deactivate_person(person_id: str):
    return pg_exec(
        "UPDATE miniapp_role_people SET is_active=false, ended_at=COALESCE(ended_at, now()), updated_at=now() "
        "WHERE id::text=%s",
        (str(person_id),),
    )


def deactivate_people_of_user(user_id: str) -> list[dict]:
    """End the role cards of a login account (teamlead removed from admins)."""
    return pg_fetch(
        """UPDATE miniapp_role_people SET is_active=false, ended_at=COALESCE(ended_at, now()), updated_at=now()
           WHERE user_id::text=%s AND is_active RETURNING id::text AS id, name""",
        (str(user_id),),
    ) or []


def list_people_for_payroll():
    """Active role cards plus cards ended (ended_at set) - those count in the periods that began before the end."""
    return pg_fetch(
        f"""SELECT {_PERSON_COLS}, p.is_active, p.ended_at FROM miniapp_role_people p
            LEFT JOIN app_users u ON u.id = p.user_id
            WHERE p.is_active OR p.ended_at IS NOT NULL ORDER BY p.created_at"""
    )


def get_person_for_payroll(person_id: str):
    return pg_one(
        f"""SELECT {_PERSON_COLS}, p.is_active, p.ended_at FROM miniapp_role_people p
            LEFT JOIN app_users u ON u.id = p.user_id
            WHERE p.id::text=%s AND (p.is_active OR p.ended_at IS NOT NULL)""",
        (str(person_id),),
    )


def role_holders_with_access(role_id: str):
    return pg_fetch(
        """SELECT p.user_id::text AS user_id, u.telegram_id FROM miniapp_role_people p
           JOIN app_users u ON u.id = p.user_id AND u.role='admin'
           WHERE p.role_id::text=%s AND p.is_active""",
        (str(role_id),),
    )


def get_setting(key: str, default: str = "") -> str:
    row = pg_one("SELECT value FROM miniapp_role_settings WHERE key=%s", (key,))
    return row["value"] if row else default


def set_setting(key: str, value: str):
    return pg_exec(
        """INSERT INTO miniapp_role_settings(key, value) VALUES (%s,%s)
           ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()""",
        (key, value),
    )
