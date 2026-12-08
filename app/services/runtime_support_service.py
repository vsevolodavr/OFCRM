"""Runtime helpers extracted from legacy miniapp module."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
from datetime import datetime, timedelta, timezone
from html import escape
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from flask import g

from app.db.pg import pg_exec, pg_fetch, pg_one


BOT_TOKEN = os.getenv("BOT_TOKEN", "")
MINI_APP_URL = os.getenv("MINI_APP_URL", "https://onlycashsyndicate.duckdns.org/miniapp")

_storage_root = Path(os.getenv("MINIAPP_STORAGE_DIR", Path.cwd() / "storage" / "miniapp"))
_screen_tmp_dir = _storage_root / "income_screens" / "tmp"
_screen_final_dir = _storage_root / "income_screens" / "final"


def to_str(v):
    return str(v) if v is not None else None


def safe_token(token: str) -> str:
    t = (token or "").strip()
    if not re.match(r"^[a-f0-9]{32}$", t):
        return ""
    return t


def parse_iso_date(value: str):
    v = (value or "").strip()
    if not re.match(r"^\d{4}-\d{2}-\d{2}$", v):
        return None
    try:
        return datetime.strptime(v, "%Y-%m-%d").date()
    except Exception:
        return None


def _meta_path(token: str, final: bool) -> Path:
    folder = _screen_final_dir if final else _screen_tmp_dir
    return folder / f"{token}.json"


def read_screen_meta(token: str) -> tuple[dict | None, bool]:
    token = safe_token(token)
    if not token:
        return None, False
    for final in (False, True):
        p = _meta_path(token, final)
        if p.exists():
            try:
                return json.loads(p.read_text(encoding="utf-8")), final
            except Exception:
                return None, final
    return None, False


def write_screen_meta(token: str, meta: dict, final: bool):
    p = _meta_path(token, final)
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(meta, ensure_ascii=False), encoding="utf-8")


def screen_file_from_meta(meta: dict) -> Path | None:
    rel = (meta or {}).get("storage_rel_path") or ""
    if not rel:
        return None
    p = (_storage_root / rel).resolve()
    root = _storage_root.resolve()
    try:
        p.relative_to(root)
    except Exception:
        return None
    return p


def cleanup_screen_token(token: str):
    meta, _ = read_screen_meta(token)
    if meta:
        f = screen_file_from_meta(meta)
        if f and f.exists():
            try:
                f.unlink()
            except Exception:
                pass
    for final in (False, True):
        p = _meta_path(token, final)
        if p.exists():
            try:
                p.unlink()
            except Exception:
                pass


def admin_settings_for_user(user_id: str | None = None) -> dict:
    uid = user_id or getattr(g, "user_id", None)
    if not uid:
        return {"notifications_enabled": True, "can_approve": True}
    row = pg_one(
        """SELECT COALESCE(s.notifications_enabled, true) AS notifications_enabled,
                  COALESCE(s.can_approve, true) AS can_approve,
                  COALESCE(s.can_delete_income, false) AS can_delete_income
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           WHERE u.id=%s""",
        (to_str(uid),),
    )
    if not row:
        return {"notifications_enabled": True, "can_approve": True, "can_delete_income": False}
    return {
        "notifications_enabled": bool(row.get("notifications_enabled", True)),
        "can_approve": bool(row.get("can_approve", True)),
        "can_delete_income": bool(row.get("can_delete_income", False)),
    }


def admin_can_approve(user_id: str | None = None) -> bool:
    return bool(admin_settings_for_user(user_id).get("can_approve", True))


def _miniapp_url() -> str:
    version = os.getenv("MINI_APP_VERSION", "").strip()
    return f"{MINI_APP_URL}?v={version}" if version else MINI_APP_URL


def notify_operator_invited(telegram_id: int | str | None, display_name: str | None = None) -> bool:
    name = (display_name or "").strip() or "оператор"
    text = (
        f"Доступ к OFBOT открыт, {escape(name)}.\n\n"
        "1) Нажмите /start в этом боте\n"
        "2) Откройте приложение кнопкой ниже\n\n"
        "Если видите белый экран — полностью закройте Mini App и откройте только этой кнопкой."
    )
    return _telegram_send_message(telegram_id, text, "Открыть OFBOT")


def _telegram_send_message(chat_id: int | str | None, text: str, button_text: str = "Открыть приложение") -> bool:
    if not BOT_TOKEN or not chat_id:
        return False
    payload = {
        "chat_id": str(chat_id),
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
        "reply_markup": json.dumps(
            {
                "inline_keyboard": [
                    [
                        {
                            "text": button_text,
                            "web_app": {"url": _miniapp_url()},
                            "style": "primary",
                        }
                    ]
                ]
            }
        ),
    }
    try:
        req = Request(
            f"https://api.telegram.org/bot{BOT_TOKEN}/sendMessage",
            data=urlencode(payload).encode(),
            method="POST",
        )
        with urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return bool(data.get("ok"))
    except Exception:
        return False


def _admin_telegram_ids() -> list[int]:
    rows = pg_fetch(
        """SELECT u.telegram_id, COALESCE(s.notifications_enabled, true) AS notifications_enabled
           FROM app_users u
           LEFT JOIN miniapp_admin_settings s ON s.user_id = u.id
           WHERE u.role='admin'
             AND COALESCE(u.status,'active')='active'
             AND u.telegram_id IS NOT NULL"""
    )
    ids = {
        int(r.get("telegram_id"))
        for r in rows
        if r.get("telegram_id") and bool(r.get("notifications_enabled", True))
    }
    return sorted(ids)


def _operator_telegram_info(operator_id: str) -> dict:
    row = pg_one(
        """SELECT o.id AS operator_id,
                  u.telegram_id,
                  u.username,
                  COALESCE(o.display_name, u.display_name, 'Оператор') AS display_name
           FROM operators o
           JOIN app_users u ON u.id = o.user_id
           WHERE o.id = %s""",
        (operator_id,),
    )
    if not row:
        return {"telegram_id": None, "username": None, "display_name": "Оператор"}
    return {
        "telegram_id": int(row["telegram_id"]) if row.get("telegram_id") else None,
        "username": (row.get("username") or "").strip().lstrip("@") or None,
        "display_name": row.get("display_name") or "Оператор",
    }


def _income_note_details_text(note: str) -> str:
    raw = (note or "").strip()
    if not raw:
        return ""
    labels = {
        "paypal_sender": "Имя отправителя",
        "card_comment": "Комментарий",
        "of": "OnlyFans",
        "tg": "Telegram",
    }
    lines = []
    unknown = []
    for part in re.split(r"\s*\|\s*", raw):
        p = (part or "").strip()
        if not p:
            continue
        if ":" not in p:
            unknown.append(p)
            continue
        key, value = p.split(":", 1)
        key = key.strip().lower()
        value = value.strip()
        if key == "paypal_recipient":
            continue
        label = labels.get(key)
        if label and value:
            lines.append(f"{label}: {escape(value)}")
        else:
            unknown.append(p)
    if unknown:
        lines.append(f"Доп. инфо: {escape(' | '.join(unknown))}")
    return ("\n" + "\n".join(lines)) if lines else ""


def notify_admins_bot(title: str, body: str, payload: dict | None = None, operator_id: str | None = None):
    from app.services.admin_bot_message_service import format_admin_bot_message

    p = payload or {}
    op_id = operator_id or p.get("operator_id")
    text = format_admin_bot_message(p, operator_id=op_id, title=title, body=body)
    for tg_id in _admin_telegram_ids():
        _telegram_send_message(tg_id, text)


def notify_operator_bot(operator_id: str | None, title: str, body: str):
    if not operator_id:
        return
    op = _operator_telegram_info(operator_id)
    text = f"<b>{title}</b>\n{body or ''}\n\nОткройте Mini App для деталей."
    _telegram_send_message(op.get("telegram_id"), text)


def insert_operator_notification(
    operator_id: str,
    title: str,
    body: str,
    payload: dict,
    related_entity_type: str = "income_entry",
    related_entity_id: str | None = None,
    conn=None,
):
    p = dict(payload or {})
    p["target"] = "operator"
    p["require_action"] = False
    rel_id = related_entity_id if related_entity_id is not None else p.get("entry_id")
    pg_exec(
        """INSERT INTO admin_notifications
           (type, related_entity_type, related_entity_id, operator_id, status, title, body, payload_json)
           VALUES ('payment_confirmation',%s,%s,%s,'new',%s,%s,%s::jsonb)""",
        (related_entity_type, rel_id, operator_id, title, body, json.dumps(p)),
        conn=conn,
    )
    notify_operator_bot(operator_id, title, body)


def shift_submission_payload(submission_id: str, operator_id: str, dates, period_start, period_end):
    op_user = pg_one(
        """SELECT u.telegram_id, u.username, u.display_name
           FROM operators o JOIN app_users u ON u.id=o.user_id
           WHERE o.id=%s""",
        (operator_id,),
    ) or {}
    return {
        "kind": "shift_request",
        "target": "admin",
        "require_action": True,
        "submission_id": submission_id,
        "dates": list(dates),
        "period_start": str(period_start),
        "period_end": str(period_end),
        "operator_tg_id": int(op_user.get("telegram_id") or 0) or None,
        "operator_username": (op_user.get("username") or "").lstrip("@") or "",
        "operator_display_name": op_user.get("display_name") or "Оператор",
    }


def fetch_telegram_user_profile(tg_id: int) -> dict | None:
    if not BOT_TOKEN or not tg_id:
        return None
    try:
        req = Request(
            f"https://api.telegram.org/bot{BOT_TOKEN}/getChat",
            data=urlencode({"chat_id": str(tg_id)}).encode(),
            method="POST",
        )
        with urlopen(req, timeout=5) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        if not payload.get("ok"):
            return None
        r = payload.get("result") or {}
        display_name = ((r.get("first_name") or "") + " " + (r.get("last_name") or "")).strip()
        username = (r.get("username") or "").strip().lstrip("@")
        return {"display_name": display_name, "username": username, "photo_url": ""}
    except Exception:
        return None


def clean_name(v: str | None) -> str:
    name = (v or "").strip().lstrip("@").strip()
    if re.match(r"^op_\d+$", name, flags=re.IGNORECASE):
        return ""
    return name


def clean_username(v: str | None) -> str:
    u = (v or "").strip().lstrip("@")
    if not u:
        return ""
    if re.match(r"^op_\d+$", u, flags=re.IGNORECASE):
        return ""
    if not re.match(r"^[A-Za-z][A-Za-z0-9_]{4,31}$", u):
        return ""
    return u


def maybe_send_goal_milestone_bot(entry: dict | None, conn=None):
    # Reuse current production logic until milestone flow is moved out of legacy.
    from app.web.api_miniapp_legacy import _maybe_send_goal_milestone_bot

    return _maybe_send_goal_milestone_bot(entry, conn=conn)

