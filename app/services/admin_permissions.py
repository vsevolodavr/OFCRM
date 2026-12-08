from __future__ import annotations

from app.db.pg import pg_exec, pg_one

ADMIN_PERMISSION_DEFAULTS = {
    "notifications_enabled": True,
    "can_approve": True,
    "can_manage_admins": True,
    "can_manage_payroll": True,
    "can_view_other_teams": True,
    "can_view_analytics": True,
    "can_delete_income": False,
}

ADMIN_PERMISSION_FIELDS = tuple(ADMIN_PERMISSION_DEFAULTS.keys())


def _str(value):
    return str(value) if value is not None else None


def default_admin_permissions() -> dict[str, bool]:
    return dict(ADMIN_PERMISSION_DEFAULTS)


def get_admin_permissions(user_id: str | None) -> dict[str, bool]:
    uid = _str(user_id)
    if not uid:
        return default_admin_permissions()
    row = pg_one(
        """SELECT
               COALESCE(s.notifications_enabled, true) AS notifications_enabled,
               COALESCE(s.can_approve, true) AS can_approve,
               COALESCE(s.can_manage_admins, true) AS can_manage_admins,
               COALESCE(s.can_manage_payroll, true) AS can_manage_payroll,
               COALESCE(s.can_view_other_teams, true) AS can_view_other_teams,
               COALESCE(s.can_view_analytics, true) AS can_view_analytics,
               COALESCE(s.can_delete_income, false) AS can_delete_income
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           WHERE u.id=%s""",
        (uid,),
    )
    if not row:
        return default_admin_permissions()
    return {
        key: bool(row.get(key, default))
        for key, default in ADMIN_PERMISSION_DEFAULTS.items()
    }


def upsert_admin_permissions(user_id: str, permissions: dict, updated_by_user_id: str | None):
    values = {
        key: bool(permissions.get(key, default))
        for key, default in ADMIN_PERMISSION_DEFAULTS.items()
    }
    return pg_exec(
        """INSERT INTO miniapp_admin_settings (
               user_id,
               notifications_enabled,
               can_approve,
               can_manage_admins,
               can_manage_payroll,
               can_view_other_teams,
               can_view_analytics,
               can_delete_income,
               updated_by_user_id
           )
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (user_id) DO UPDATE
           SET notifications_enabled=EXCLUDED.notifications_enabled,
               can_approve=EXCLUDED.can_approve,
               can_manage_admins=EXCLUDED.can_manage_admins,
               can_manage_payroll=EXCLUDED.can_manage_payroll,
               can_view_other_teams=EXCLUDED.can_view_other_teams,
               can_view_analytics=EXCLUDED.can_view_analytics,
               can_delete_income=EXCLUDED.can_delete_income,
               updated_at=now(),
               updated_by_user_id=EXCLUDED.updated_by_user_id
           RETURNING *""",
        (
            _str(user_id),
            values["notifications_enabled"],
            values["can_approve"],
            values["can_manage_admins"],
            values["can_manage_payroll"],
            values["can_view_other_teams"],
            values["can_view_analytics"],
            values["can_delete_income"],
            _str(updated_by_user_id),
        ),
    )


def has_admin_permission(
    permissions: dict | None,
    permission_name: str,
    *,
    is_owner: bool = False,
) -> bool:
    if permission_name not in ADMIN_PERMISSION_DEFAULTS:
        return False
    if is_owner and permission_name != "can_delete_income":
        return True
    if not permissions:
        return bool(ADMIN_PERMISSION_DEFAULTS[permission_name])
    return bool(permissions.get(permission_name, ADMIN_PERMISSION_DEFAULTS[permission_name]))
