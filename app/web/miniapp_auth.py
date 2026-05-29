from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
from urllib.parse import parse_qsl
from urllib.request import Request, urlopen

from flask import session

from app.db.pg import pg_exec, pg_one
from app.services.admin_permissions import get_admin_permissions, has_admin_permission
from app.services.access import resolve_scope
from app.web.common.decorators import build_require_admin, build_require_auth
from app.web.common.decorators import build_require_admin_permission
from app.web.common.responses import jsonify_safe

BOT_TOKEN = os.getenv("BOT_TOKEN", "")


def to_str(v):
    return str(v) if v is not None else None


def jsonify_fn(payload, status=200):
    return jsonify_safe(payload, status)


def clear_miniapp_session():
    for key in ("ma_tg_id", "ma_user_id", "ma_is_admin", "ma_display_name", "ma_operator_id"):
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


def apply_miniapp_session(tg_id: int, user: dict, operator: dict | None, is_admin: bool) -> None:
    session["ma_tg_id"] = int(tg_id)
    session["ma_user_id"] = to_str(user["id"])
    session["ma_is_admin"] = bool(is_admin)
    session["ma_display_name"] = user.get("display_name")
    session["ma_operator_id"] = to_str(operator["id"]) if operator else None


def validate_init_data(init_data: str) -> dict | None:
    if not init_data or not BOT_TOKEN:
        return None
    try:
        parsed = dict(parse_qsl(init_data, keep_blank_values=True))
        hash_value = parsed.pop("hash", None)
        if not hash_value:
            return None
        check_str = "\n".join(f"{k}={v}" for k, v in sorted(parsed.items()))
        secret = hmac.new(b"WebAppData", BOT_TOKEN.encode(), hashlib.sha256).digest()
        calc = hmac.new(secret, check_str.encode(), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(calc, hash_value):
            return None
        user_raw = parsed.get("user")
        return json.loads(user_raw) if user_raw else None
    except Exception:
        return None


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

    apply_miniapp_session(tg_id, user, operator, is_admin)
    return True, "", 200


def fetch_telegram_user_profile(tg_id: int) -> dict | None:
    if not BOT_TOKEN or not tg_id:
        return None
    try:
        req = Request(f"https://api.telegram.org/bot{BOT_TOKEN}/getChat?chat_id={int(tg_id)}")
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
    if not init_data:
        clear_miniapp_session()
        return {"ok": False, "error": "unauthorized"}, 401

    tg_user = validate_init_data(init_data)
    if not tg_user:
        return {"ok": False, "error": "invalid_init_data"}, 403

    tg_id = int(tg_user["id"])
    ok, user, operator, is_admin, err, status = resolve_miniapp_access(tg_id)
    if not ok:
        clear_miniapp_session()
        return {"ok": False, "error": err}, status

    name = ((tg_user.get("first_name") or "") + " " + (tg_user.get("last_name") or "")).strip()
    username = tg_user.get("username", "")
    photo_url = tg_user.get("photo_url", "")
    if not photo_url:
        profile = fetch_telegram_user_profile(tg_id) or {}
        photo_url = profile.get("photo_url") or ""
    if name or photo_url:
        pg_exec(
            """UPDATE app_users SET display_name=COALESCE(NULLIF(%s,''), display_name),
               username=COALESCE(NULLIF(%s,''), username),
               photo_url=COALESCE(NULLIF(%s,''), photo_url)
               WHERE id=%s""",
            (name, username, photo_url, to_str(user["id"])),
        )
        if name:
            user = dict(user)
            user["display_name"] = name

    apply_miniapp_session(tg_id, user, operator, is_admin)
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
        "display_name": user["display_name"],
        "photo_url": user.get("photo_url") or "",
        "operator_id": to_str(operator["id"]) if operator else None,
        "admin_permissions": admin_permissions,
        "can_manage_admins": can_manage_admins,
        "can_manage_payroll": can_manage_payroll,
        "can_view_other_teams": can_view_other_teams,
        "can_view_analytics": can_view_analytics,
        "can_approve": can_approve,
        "can_delete_income": can_delete_income,
    }, 200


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
)

require_admin = build_require_admin(require_auth, jsonify_fn)
require_admin_permission = build_require_admin_permission(require_auth, jsonify_fn)
