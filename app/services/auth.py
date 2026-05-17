"""Роли и права. Одно место для всех проверок."""
from app.db.pg import pg_one

# tg_ids демо-операторов — их данные защищены от cleardb и удаления.
DEMO_TGS: tuple[int, ...] = (
    7000001, 7000002, 7000003, 7000004,
    7000005, 7000006, 7000007, 7000008,
)


def is_admin(uid: int) -> bool:
    """Admin access is granted only by active PostgreSQL app_users role."""
    u = pg_one("SELECT role, status FROM app_users WHERE telegram_id=%s", (int(uid),))
    return bool(u and (u.get("status") or "active") == "active" and u.get("role") == "admin")


def is_auth(uid: int) -> bool:
    """Bot/Mini App access follows the same active-user rules as the Mini App."""
    u = pg_one("SELECT id, role, status FROM app_users WHERE telegram_id=%s", (int(uid),))
    if not u or (u.get("status") or "active") != "active":
        return False
    role = u.get("role")
    if role == "admin":
        return True
    if role != "operator":
        return False
    op = pg_one(
        "SELECT id FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
        (str(u["id"]),),
    )
    return bool(op)
