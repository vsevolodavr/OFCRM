"""Shared decorators for Mini App route authorization."""
from functools import wraps

from flask import g, request, session

from app.db.pg import pg_one
from app.services.admin_permissions import get_admin_permissions, has_admin_permission
from app.services.access import resolve_scope


def build_require_auth(
    jsonify_fn,
    ensure_runtime_dirs_fn,
    ensure_schema_fn,
    cleanup_screens_fn,
    restore_session_fn,
    clear_session_fn,
    to_str_fn,
    resolve_user_fn=None,
):
    def require_auth(f):
        @wraps(f)
        def wrapper(*args, **kwargs):
            ensure_runtime_dirs_fn()
            ensure_schema_fn()
            cleanup_screens_fn()

            if resolve_user_fn is not None:
                user, err, status = resolve_user_fn()
                if not user:
                    return jsonify_fn({"ok": False, "error": err}, status)
            else:
                tg_id = session.get("ma_tg_id")
                if not tg_id:
                    ok, err, status = restore_session_fn(request.headers.get("X-Telegram-Init-Data") or "")
                    if not ok:
                        return jsonify_fn({"ok": False, "error": err}, status)
                    tg_id = session.get("ma_tg_id")

                user = pg_one("SELECT * FROM app_users WHERE telegram_id=%s", (int(tg_id),))
                if not user:
                    clear_session_fn()
                    return jsonify_fn({"ok": False, "error": "access_denied"}, 403)

            if (user.get("status") or "active") != "active":
                clear_session_fn()
                return jsonify_fn({"ok": False, "error": "access_denied"}, 403)
            if (user.get("role") or "") not in ("admin", "operator"):
                clear_session_fn()
                return jsonify_fn({"ok": False, "error": "access_denied"}, 403)

            is_admin = user.get("role") == "admin"
            op = pg_one(
                "SELECT id FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
                (to_str_fn(user["id"]),),
            )
            operator_id = to_str_fn(op["id"]) if op else None
            # Item 27: a teamlead who is also an operator works in "operator mode" (session flag): every
            # request is then handled exactly as for an operator (income rules, own data only).
            from app.web.miniapp_auth import operator_mode_requested

            if is_admin and operator_id and operator_mode_requested():
                is_admin = False
                user = {**user, "role": "operator"}
            if not is_admin and not operator_id:
                clear_session_fn()
                return jsonify_fn({"ok": False, "error": "operator_not_configured"}, 403)

            if not is_admin:
                if not operator_id:
                    clear_session_fn()
                    return jsonify_fn({"ok": False, "error": "operator_not_configured"}, 403)

            tg_id = int(user.get("telegram_id") or 0)
            # keep session synchronized with current DB state
            session["ma_tg_id"] = tg_id
            session["ma_user_id"] = to_str_fn(user["id"])
            session["ma_is_admin"] = is_admin
            session["ma_display_name"] = user.get("display_name")
            session["ma_operator_id"] = operator_id

            g.tg_id = tg_id
            g.is_admin = is_admin
            g.operator_id = operator_id
            g.user_id = to_str_fn(user["id"])
            g.scope = resolve_scope(user, operator_id)
            g.admin_permissions = get_admin_permissions(g.user_id) if is_admin else {}
            return f(*args, **kwargs)

        return wrapper

    return require_auth


def build_require_admin(require_auth, jsonify_fn):
    def require_admin(f):
        @wraps(f)
        @require_auth
        def wrapper(*args, **kwargs):
            if not g.is_admin:
                return jsonify_fn({"ok": False, "error": "forbidden"}, 403)
            return f(*args, **kwargs)

        return wrapper

    return require_admin


def build_require_admin_permission(require_auth, jsonify_fn):
    def require_admin_permission(permission_name: str):
        def decorator(f):
            @wraps(f)
            @require_auth
            def wrapper(*args, **kwargs):
                if not g.is_admin:
                    return jsonify_fn({"ok": False, "error": "forbidden"}, 403)
                allowed = has_admin_permission(
                    getattr(g, "admin_permissions", None),
                    permission_name,
                    is_owner=bool(getattr(getattr(g, "scope", None), "is_owner", False)),
                )
                if not allowed:
                    return jsonify_fn({"ok": False, "error": permission_name + "_disabled"}, 403)
                return f(*args, **kwargs)

            return wrapper

        return decorator

    return require_admin_permission
