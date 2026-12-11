from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
from datetime import datetime, timezone
from urllib.parse import parse_qsl
from urllib.request import Request, urlopen

from flask import session

from app.db.pg import pg_exec, pg_one
from app.services.admin_permissions import get_admin_permissions, has_admin_permission
from app.services.access import resolve_scope
from app.services.browser_login_service import consume_browser_login_token
from app.services.view_as_service import can_use_view_as, consume_token, resolve_session_token
from app.web.common.decorators import build_require_admin, build_require_auth
from app.web.common.decorators import build_require_admin_permission
from app.web.common.responses import jsonify_safe

TELEGRAM_LOGIN_MAX_AGE_SECONDS = int(os.getenv("TELEGRAM_LOGIN_MAX_AGE_SECONDS", "900") or 900)
TELEGRAM_LOGIN_BOT_USERNAME = (
    os.getenv("TELEGRAM_LOGIN_BOT_USERNAME")
    or os.getenv("BOT_USERNAME")
    or ""
).strip().lstrip("@")
_telegram_login_bot_username_cache = TELEGRAM_LOGIN_BOT_USERNAME or None


def _bot_token() -> str:
    return str(os.getenv("BOT_TOKEN", "") or "").strip()


def to_str(v):
    return str(v) if v is not None else None


def jsonify_fn(payload, status=200):
    return jsonify_safe(payload, status)


def clear_miniapp_session():
    for key in (
        "ma_tg_id",
        "ma_user_id",
        "ma_is_admin",
        "ma_display_name",
        "ma_operator_id",
        "ma_auth_source",
        "ma_view_as_active",
        "ma_view_as_owner_tg",
    ):
        session.pop(key, None)


def resolve_miniapp_access(tg_id: int) -> tuple[bool, dict | None, dict | None, bool, str, int]:
    try:
        tg_id = int(tg_id)
    except Exception:
        return False, None, None, False, "access_denied", 403

    user = pg_one("SELECT * FROM app_users WHERE telegram_id=%s", (tg_id,))
    if not user:
        return False, None, None, False, "access_denied", 403
    if (user.get("status") or "active") != "active":
        return False, user, None, False, "access_denied", 403

    role = user.get("role") or ""
    if role == "admin":
        operator = pg_one(
            "SELECT * FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
            (to_str(user["id"]),),
        )
        return True, user, operator, True, "", 200
    if role != "operator":
        return False, user, None, False, "access_denied", 403

    operator = pg_one(
        "SELECT * FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
        (to_str(user["id"]),),
    )
    if not operator:
        return False, user, None, False, "operator_not_configured", 403
    return True, user, operator, False, "", 200


def apply_miniapp_session(
    tg_id: int,
    user: dict,
    operator: dict | None,
    is_admin: bool,
    *,
    auth_source: str | None = None,
) -> None:
    session["ma_tg_id"] = int(tg_id)
    session["ma_user_id"] = to_str(user["id"])
    session["ma_is_admin"] = bool(is_admin)
    session["ma_display_name"] = user.get("display_name")
    session["ma_operator_id"] = to_str(operator["id"]) if operator else None
    if auth_source:
        session["ma_auth_source"] = str(auth_source)


def apply_view_as_session(owner_tg: int, user: dict, operator: dict | None, is_admin: bool) -> None:
    session.pop("ma_operator_mode", None)
    session["ma_view_as_active"] = True
    session["ma_view_as_owner_tg"] = int(owner_tg)
    apply_miniapp_session(int(user.get("telegram_id") or 0), user, operator, is_admin)


def operator_mode_requested() -> bool:
    """Item 27: the teamlead+operator mode. The app sends it with every request (kept in localStorage),
    because Telegram Web may drop the session cookie and the session is then rebuilt from init data."""
    from flask import has_request_context, request

    if has_request_context():
        raw = (request.headers.get("X-MiniApp-Operator-Mode") or "").strip()
        if raw in ("0", "1"):
            if raw == "1":
                session["ma_operator_mode"] = True
            else:
                session.pop("ma_operator_mode", None)
            return raw == "1"
    return bool(session.get("ma_operator_mode"))


def clear_view_as_session_flags() -> None:
    session.pop("ma_view_as_active", None)
    session.pop("ma_view_as_owner_tg", None)


def _operator_for_user(user: dict) -> dict | None:
    return pg_one(
        "SELECT * FROM operators WHERE user_id=%s AND is_active=true LIMIT 1",
        (to_str(user["id"]),),
    )


def _is_admin_user(user: dict) -> bool:
    return (user.get("role") or "") == "admin"


def _apply_user_access(user: dict) -> tuple[bool, dict | None, bool, str, int]:
    is_admin = _is_admin_user(user)
    operator = _operator_for_user(user)
    if not is_admin and not operator:
        return False, None, False, "operator_not_configured", 403
    tg_id = int(user.get("telegram_id") or 0)
    if not tg_id:
        return False, None, False, "access_denied", 403
    return True, operator, is_admin, "", 200


def _build_auth_response(user: dict, operator: dict | None, is_admin: bool, tg_id: int):
    # Item 27: teamlead + operator in one account; operator mode is a session flag (see decorators).
    can_operator_mode = bool(is_admin and operator)
    operator_mode = bool(can_operator_mode and operator_mode_requested())
    if not can_operator_mode:
        session.pop("ma_operator_mode", None)
    if operator_mode:
        user = {**user, "role": "operator"}
        is_admin = False
        session["ma_is_admin"] = False
    scope = resolve_scope(user, to_str(operator["id"]) if operator else None)
    admin_permissions = get_admin_permissions(to_str(user["id"])) if is_admin else {}
    can_manage_admins = is_admin and has_admin_permission(
        admin_permissions,
        "can_manage_admins",
        is_owner=scope.is_owner,
    )
    can_manage_payroll = is_admin and has_admin_permission(
        admin_permissions,
        "can_manage_payroll",
        is_owner=scope.is_owner,
    )
    can_view_other_teams = is_admin and has_admin_permission(
        admin_permissions,
        "can_view_other_teams",
        is_owner=scope.is_owner,
    )
    can_view_analytics = is_admin and has_admin_permission(
        admin_permissions,
        "can_view_analytics",
        is_owner=scope.is_owner,
    )
    can_approve = is_admin and has_admin_permission(
        admin_permissions,
        "can_approve",
        is_owner=scope.is_owner,
    )
    can_delete_income = is_admin and has_admin_permission(
        admin_permissions,
        "can_delete_income",
        is_owner=scope.is_owner,
    )
    return {
        "ok": True,
        "role": "admin" if is_admin else "operator",
        "scope_role": scope.role,
        "scope": scope.to_dict(),
        "tg_id": tg_id,
        "user_id": to_str(user["id"]),
        "display_name": user.get("display_name"),
        "photo_url": user.get("photo_url") or "",
        "operator_id": to_str(operator["id"]) if operator else None,
        "admin_permissions": admin_permissions,
        "can_manage_admins": can_manage_admins,
        "can_manage_payroll": can_manage_payroll,
        "can_view_other_teams": can_view_other_teams,
        "can_view_analytics": can_view_analytics,
        "can_approve": can_approve,
        "can_delete_income": can_delete_income,
        "can_operator_mode": can_operator_mode,
        "operator_mode": operator_mode,
    }


def validate_init_data(init_data: str) -> dict | None:
    token = _bot_token()
    if not init_data or not token:
        return None
    try:
        parsed = dict(parse_qsl(init_data, keep_blank_values=True))
        hash_value = parsed.pop("hash", None)
        if not hash_value:
            return None
        check_str = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
        secret = hmac.new(b"WebAppData", token.encode(), hashlib.sha256).digest()
        calc = hmac.new(secret, check_str.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calc, hash_value):
            return None
        user_raw = parsed.get("user")
        return json.loads(user_raw) if user_raw else None
    except Exception:
        return None


def get_telegram_login_bot_username() -> str:
    global _telegram_login_bot_username_cache
    if _telegram_login_bot_username_cache:
        return _telegram_login_bot_username_cache
    token = _bot_token()
    if not token:
        return ""
    try:
        req = Request(f"https://api.telegram.org/bot{token}/getMe")
        with urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
        if payload.get("ok"):
            username = str((payload.get("result") or {}).get("username") or "").strip().lstrip("@")
            if username:
                _telegram_login_bot_username_cache = username
                return username
    except Exception:
        return ""
    return ""


def validate_telegram_login_data(data: dict, *, max_age_seconds: int | None = None) -> dict | None:
    token = _bot_token()
    if not token or not data:
        return None
    try:
        allowed_keys = {"id", "first_name", "last_name", "username", "photo_url", "auth_date", "hash"}
        payload = {
            str(k): "" if v is None else str(v)
            for k, v in dict(data).items()
            if str(k) in allowed_keys
        }
        hash_value = payload.pop("hash", "").strip()
        if not hash_value:
            return None

        auth_date = int(payload.get("auth_date") or "0")
        ttl = TELEGRAM_LOGIN_MAX_AGE_SECONDS if max_age_seconds is None else int(max_age_seconds)
        if ttl > 0:
            now_ts = int(datetime.now(timezone.utc).timestamp())
            if auth_date <= 0 or abs(now_ts - auth_date) > ttl:
                return None

        check_str = "\n".join(f"{k}={v}" for k, v in sorted(payload.items()) if v != "")
        secret = hashlib.sha256(token.encode()).digest()
        calc = hmac.new(secret, check_str.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calc, hash_value):
            return None

        tg_id = int(payload.get("id") or "0")
        if tg_id <= 0:
            return None
        return {
            "id": tg_id,
            "first_name": payload.get("first_name", ""),
            "last_name": payload.get("last_name", ""),
            "username": payload.get("username", ""),
            "photo_url": payload.get("photo_url", ""),
            "auth_date": auth_date,
        }
    except Exception:
        return None


def sanitize_next_path(value: str | None, default: str = "/miniapp") -> str:
    raw = (value or "").strip()
    if not raw:
        return default
    if not raw.startswith("/") or raw.startswith("//"):
        return default
    return raw


def restore_session_from_init_data(init_data: str) -> tuple[bool, str, int]:
    init_data = (init_data or "").strip()
    if not init_data:
        return False, "unauthorized", 401

    tg_user = validate_init_data(init_data)
    if not tg_user:
        clear_miniapp_session()
        return False, "invalid_init_data", 403

    tg_id = int(tg_user["id"])
    ok, user, operator, is_admin, err, status = resolve_miniapp_access(tg_id)
    if not ok:
        clear_miniapp_session()
        return False, err, status

    apply_miniapp_session(tg_id, user, operator, is_admin, auth_source="telegram_webapp")
    clear_view_as_session_flags()
    return True, "", 200


def _user_from_session() -> dict | None:
    user_id = to_str(session.get("ma_user_id"))
    if user_id:
        return pg_one("SELECT * FROM app_users WHERE id=%s", (user_id,))
    tg_id = int(session.get("ma_tg_id") or 0)
    if tg_id:
        return pg_one("SELECT * FROM app_users WHERE telegram_id=%s", (tg_id,))
    return None


def _session_auth_response() -> tuple[dict, int]:
    user = _user_from_session()
    if not user:
        clear_miniapp_session()
        return {"ok": False, "error": "unauthorized"}, 401
    ok, operator, is_admin, err, status = _apply_user_access(user)
    if not ok:
        clear_miniapp_session()
        return {"ok": False, "error": err}, status
    apply_miniapp_session(
        int(user.get("telegram_id") or 0),
        user,
        operator,
        is_admin,
        auth_source=str(session.get("ma_auth_source") or "browser"),
    )
    return _build_auth_response(user, operator, is_admin, int(user["telegram_id"])), 200


def sync_user_profile_from_telegram(user: dict, tg_user: dict) -> dict:
    tg_id = int(tg_user["id"])
    name = clean_name(((tg_user.get("first_name") or "") + " " + (tg_user.get("last_name") or "")).strip())
    username = clean_username(tg_user.get("username", ""))
    photo_url = (tg_user.get("photo_url") or "").strip()
    if name or username or photo_url:
        pg_exec(
            """UPDATE app_users SET display_name=COALESCE(NULLIF(%s,''), display_name),
               username=COALESCE(NULLIF(%s,''), username),
               photo_url=COALESCE(NULLIF(%s,''), photo_url)
               WHERE id=%s""",
            (name, username, photo_url, to_str(user["id"])),
        )
        user = dict(user)
        if name:
            user["display_name"] = name
        if username:
            user["username"] = username
        if photo_url:
            user["photo_url"] = photo_url
    return user


def establish_browser_session_from_telegram_login(data: dict) -> tuple[bool, str, int]:
    tg_user = validate_telegram_login_data(data)
    if not tg_user:
        clear_miniapp_session()
        return False, "invalid_telegram_login", 403

    tg_id = int(tg_user["id"])
    ok, user, operator, is_admin, err, status = resolve_miniapp_access(tg_id)
    if not ok:
        clear_miniapp_session()
        return False, err, status

    user = sync_user_profile_from_telegram(user, tg_user)
    clear_view_as_session_flags()
    apply_miniapp_session(tg_id, user, operator, is_admin, auth_source="browser")
    return True, "", 200


def establish_browser_session_from_bot_token(token: str) -> tuple[bool, str, int]:
    user = consume_browser_login_token(token)
    if not user:
        clear_miniapp_session()
        return False, "invalid_browser_login_token", 403

    ok, operator, is_admin, err, status = _apply_user_access(user)
    if not ok:
        clear_miniapp_session()
        return False, err, status

    clear_view_as_session_flags()
    apply_miniapp_session(int(user.get("telegram_id") or 0), user, operator, is_admin, auth_source="browser")
    return True, "", 200


def resolve_authenticated_user() -> tuple[dict | None, str, int]:
    """Resolve the effective Mini App user for the current request."""
    from flask import request

    header_token = (request.headers.get("X-MiniApp-View-As-Token") or "").strip()
    if header_token:
        init_data = request.headers.get("X-Telegram-Init-Data") or ""
        tg_user = validate_init_data(init_data)
        owner_tg = int(tg_user["id"]) if tg_user and tg_user.get("id") else int(session.get("ma_view_as_owner_tg") or session.get("ma_tg_id") or 0)
        if not owner_tg:
            clear_miniapp_session()
            return None, "unauthorized", 401
        user = resolve_session_token(header_token, owner_tg)
        if user:
            ok_target, operator, is_admin, err_target, status_target = _apply_user_access(user)
            if not ok_target:
                return None, err_target, status_target
            apply_view_as_session(owner_tg, user, operator, is_admin)
            session["ma_auth_source"] = str(session.get("ma_auth_source") or ("telegram_webapp" if tg_user else "browser"))
            return user, "", 200
        clear_miniapp_session()
        return None, "invalid_view_as_token", 403

    if session.get("ma_view_as_active"):
        if str(session.get("ma_auth_source") or "") == "browser":
            user_id = to_str(session.get("ma_user_id"))
            if not user_id:
                clear_miniapp_session()
                return None, "unauthorized", 401
            user = pg_one("SELECT * FROM app_users WHERE id=%s", (user_id,))
            if not user:
                clear_miniapp_session()
                return None, "access_denied", 403
            return user, "", 200

        init_data = request.headers.get("X-Telegram-Init-Data") or ""
        tg_user = validate_init_data(init_data)
        owner_tg = int(session.get("ma_view_as_owner_tg") or 0)
        if not tg_user or int(tg_user["id"]) != owner_tg:
            clear_miniapp_session()
            return None, "view_as_session_invalid", 403

        user_id = to_str(session.get("ma_user_id"))
        if not user_id:
            clear_miniapp_session()
            return None, "unauthorized", 401

        user = pg_one("SELECT * FROM app_users WHERE id=%s", (user_id,))
        if not user:
            clear_miniapp_session()
            return None, "access_denied", 403
        return user, "", 200

    tg_id = session.get("ma_tg_id")
    if not tg_id:
        if str(session.get("ma_auth_source") or "") == "browser":
            return None, "unauthorized", 401
        ok, err, status = restore_session_from_init_data(request.headers.get("X-Telegram-Init-Data") or "")
        if not ok:
            return None, err, status
        tg_id = session.get("ma_tg_id")

    user = pg_one("SELECT * FROM app_users WHERE telegram_id=%s", (int(tg_id),))
    if not user:
        clear_miniapp_session()
        return None, "access_denied", 403
    return user, "", 200


def fetch_telegram_user_profile(tg_id: int) -> dict | None:
    token = _bot_token()
    if not token or not tg_id:
        return None
    try:
        req = Request(f"https://api.telegram.org/bot{token}/getChat?chat_id={int(tg_id)}")
        with urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="replace") or "{}")
        if not payload.get("ok"):
            return None
        result = payload.get("result") or {}
        first = (result.get("first_name") or "").strip()
        last = (result.get("last_name") or "").strip()
        display_name = f"{first} {last}".strip()
        if not display_name:
            display_name = (result.get("title") or "").strip()
        photo = ((result.get("photo") or {}).get("big_file_id") or "").strip()
        return {
            "display_name": display_name,
            "username": (result.get("username") or "").strip().lstrip("@"),
            "photo_url": photo,
        }
    except Exception:
        return None


def clean_name(value: str | None) -> str:
    value = re.sub(r"\s+", " ", (value or "").strip())
    return value[:120]


def clean_username(value: str | None) -> str:
    return ((value or "").strip().lstrip("@"))[:64]


def auth_payload(data: dict):
    init_data = data.get("init_data") or data.get("initData") or ""
    as_token = str((data or {}).get("as_token") or (data or {}).get("as") or "").strip()
    if not init_data:
        if as_token:
            owner_user = _user_from_session()
            if not owner_user:
                clear_miniapp_session()
                return {"ok": False, "error": "unauthorized"}, 401
            owner_tg = int(session.get("ma_view_as_owner_tg") or owner_user.get("telegram_id") or 0)
            if not can_use_view_as(owner_tg):
                return {"ok": False, "error": "forbidden"}, 403
            target = consume_token(as_token, owner_tg)
            if not target:
                return {"ok": False, "error": "invalid_view_as_token"}, 403
            ok_target, operator, is_admin, err_target, status_target = _apply_user_access(target)
            if not ok_target:
                return {"ok": False, "error": err_target}, status_target
            apply_view_as_session(owner_tg, target, operator, is_admin)
            session["ma_auth_source"] = str(session.get("ma_auth_source") or "browser")
            return _build_auth_response(target, operator, is_admin, int(target["telegram_id"])), 200
        return _session_auth_response()

    tg_user = validate_init_data(init_data)
    if not tg_user:
        return {"ok": False, "error": "invalid_init_data"}, 403

    tg_id = int(tg_user["id"])
    ok, owner_user, owner_operator, owner_is_admin, err, status = resolve_miniapp_access(tg_id)
    if not ok:
        clear_miniapp_session()
        return {"ok": False, "error": err}, status

    if as_token:
        if not can_use_view_as(tg_id):
            return {"ok": False, "error": "forbidden"}, 403
        target = consume_token(as_token, tg_id)
        if not target:
            return {"ok": False, "error": "invalid_view_as_token"}, 403
        ok_target, operator, is_admin, err_target, status_target = _apply_user_access(target)
        if not ok_target:
            return {"ok": False, "error": err_target}, status_target
        apply_view_as_session(tg_id, target, operator, is_admin)
        session["ma_auth_source"] = "telegram_webapp"
        return _build_auth_response(target, operator, is_admin, int(target["telegram_id"])), 200

    clear_view_as_session_flags()
    owner_user = sync_user_profile_from_telegram(owner_user, tg_user)
    apply_miniapp_session(tg_id, owner_user, owner_operator, owner_is_admin, auth_source="telegram_webapp")
    return _build_auth_response(owner_user, owner_operator, owner_is_admin, tg_id), 200


def _ensure_runtime_dirs():
    return


def _ensure_miniapp_schema():
    return


def _cleanup_screens():
    return


require_auth = build_require_auth(
    jsonify_fn=jsonify_fn,
    ensure_runtime_dirs_fn=_ensure_runtime_dirs,
    ensure_schema_fn=_ensure_miniapp_schema,
    cleanup_screens_fn=_cleanup_screens,
    restore_session_fn=restore_session_from_init_data,
    clear_session_fn=clear_miniapp_session,
    to_str_fn=to_str,
    resolve_user_fn=resolve_authenticated_user,
)

require_admin = build_require_admin(require_auth, jsonify_fn)
require_admin_permission = build_require_admin_permission(require_auth, jsonify_fn)
