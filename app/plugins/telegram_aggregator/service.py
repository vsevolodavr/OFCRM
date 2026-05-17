"""Business logic for Telegram Aggregator MVP."""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from uuid import uuid4

from app.plugins.telegram_aggregator import mtproto_client as mtproto
from app.plugins.telegram_aggregator import repository as repo

def _run(coro):
    return asyncio.run(coro)


def _account_payload(row: dict) -> dict:
    return {
        "id": str(row["id"]),
        "label": row.get("label") or "",
        "phone_mask": row.get("phone_mask") or "",
        "username": row.get("username") or "",
        "avatar_url": row.get("avatar_url") or "",
        "status": row.get("status") or "needs_login",
        "connected_at": row.get("connected_at"),
        "unread_count": 0,
        "last_sync_at": row.get("last_sync_at"),
        "error": row.get("error") or "",
    }


def _dialog_payload(row: dict) -> dict:
    title = row.get("title") or row.get("username") or row.get("peer_id") or "Telegram chat"
    initials = "".join([part[:1] for part in title.split()[:2]]).upper() or "TG"
    return {
        "id": str(row["id"]),
        "account_id": str(row["account_id"]),
        "peer_id": row.get("peer_id") or "",
        "title": title,
        "username": row.get("username") or "",
        "avatar_initials": initials[:2],
        "avatar_url": row.get("avatar_url") or "",
        "last_message": row.get("last_message") or "",
        "last_message_at": row.get("last_message_at"),
        "unread_count": int(row.get("unread_count") or 0),
        "assigned_operator_id": str(row["assigned_operator_tg_id"]) if row.get("assigned_operator_tg_id") else None,
        "internal_note": row.get("internal_note") or "",
        "account_label": row.get("account_label") or "",
        "tags": [],
    }


def _message_payload(row: dict) -> dict:
    return {
        "id": str(row["id"]),
        "dialog_id": str(row["dialog_id"]),
        "account_id": str(row["account_id"]),
        "tg_message_id": int(row.get("tg_message_id") or 0),
        "direction": row.get("direction") or "in",
        "text": row.get("text") or "",
        "created_at": row.get("created_at"),
        "sender_name": row.get("sender_name") or "",
        "status": row.get("status") or "",
        "media": {
            "type": row.get("media_type") or "",
            "url": row.get("media_url") or "",
            "mime": row.get("media_mime") or "",
            "size": int(row.get("media_size") or 0),
            "name": row.get("media_name") or "",
            "meta": row.get("media_meta_json") or {},
            "expires_at": row.get("media_expires_at"),
        },
    }


def _user_payload(row: dict) -> dict:
    return {
        "telegram_id": int(row.get("telegram_id") or 0),
        "role": row.get("role") or "operator",
        "status": row.get("status") or "active",
        "display_name": row.get("display_name") or "",
        "username": row.get("username") or "",
        "avatar_url": row.get("avatar_url") or "",
    }


def list_users_payload() -> dict:
    return {"ok": True, "data": [_user_payload(row) for row in repo.list_users()]}


def upsert_user_payload(actor_id: str, data: dict) -> dict:
    raw_id = str(data.get("telegram_id") or "").strip()
    if not raw_id.isdigit():
        return {"ok": False, "error": "invalid_telegram_id"}, 400
    role = (data.get("role") or "operator").strip()
    if role not in {"admin", "operator"}:
        return {"ok": False, "error": "invalid_role"}, 400
    status = (data.get("status") or "active").strip()
    if status not in {"active", "disabled"}:
        return {"ok": False, "error": "invalid_status"}, 400
    row = repo.upsert_user(
        int(raw_id),
        role,
        status,
        (data.get("display_name") or "").strip(),
        (data.get("username") or "").strip().lstrip("@"),
    )
    repo.audit(actor_id, "upsert_user", payload={"telegram_id": int(raw_id), "role": role, "status": status})
    return {"ok": True, "data": _user_payload(row)}


def disable_user_payload(actor_id: str, telegram_id: str) -> dict:
    if not str(telegram_id or "").isdigit():
        return {"ok": False, "error": "invalid_telegram_id"}, 400
    if str(actor_id) == str(telegram_id):
        return {"ok": False, "error": "cannot_disable_self"}, 400
    row = repo.disable_user(int(telegram_id))
    if not row:
        return {"ok": False, "error": "user_not_found"}, 404
    repo.audit(actor_id, "disable_user", payload={"telegram_id": int(telegram_id)})
    return {"ok": True, "data": _user_payload(row)}


def status_payload() -> dict:
    accounts = repo.list_accounts()
    return {
        "ok": True,
        "data": {
            "enabled": True,
            "accounts_count": len(accounts),
            "has_active_account": any((a.get("status") == "active") for a in accounts),
        },
    }


def list_accounts_payload() -> dict:
    dialogs = repo.list_dialogs()
    unread_by_account: dict[str, int] = {}
    for dialog in dialogs:
        account_id = str(dialog.get("account_id"))
        unread_by_account[account_id] = unread_by_account.get(account_id, 0) + int(dialog.get("unread_count") or 0)
    accounts = []
    for row in repo.list_accounts():
        item = _account_payload(row)
        item["unread_count"] = unread_by_account.get(item["id"], 0)
        accounts.append(item)
    return {"ok": True, "data": accounts}


def start_login_payload(user_id: str, phone: str, label: str = "") -> dict:
    phone = (phone or "").strip()
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 8:
        return {"ok": False, "error": "invalid_phone"}, 400

    session_name = f"tgagg_{uuid4().hex}"
    account = repo.create_account(
        admin_tg_id=user_id,
        label=(label or f"Telegram {digits[-4:]}").strip(),
        phone_mask=mtproto.mask_phone(phone),
        session_name=session_name,
    )
    try:
        phone_code_hash = _run(mtproto.start_login(session_name, phone))
    except (mtproto.TelegramAggregatorConfigError, mtproto.TelegramAggregatorDependencyError) as exc:
        repo.update_account(str(account["id"]), status="error", error=str(exc))
        return {"ok": False, "error": str(exc)}, 500
    except Exception:
        repo.update_account(str(account["id"]), status="error", error="login_start_failed")
        return {"ok": False, "error": "login_start_failed"}, 500

    login_token = uuid4().hex
    repo.create_login_flow(login_token, str(account["id"]), session_name, phone, phone_code_hash)
    repo.audit(user_id, "login_start", account_id=str(account["id"]))
    return {"ok": True, "data": {"login_token": login_token, "account": _account_payload(account), "code_sent": True}}


def confirm_code_payload(user_id: str, login_token: str, code: str) -> dict:
    repo.cleanup_login_flows()
    state = repo.get_login_flow(login_token or "")
    if not state:
        return {"ok": False, "error": "invalid_login_token"}, 400
    code = (code or "").strip()
    if not code:
        return {"ok": False, "error": "code_required"}, 400
    try:
        result = _run(mtproto.confirm_code(state["session_name"], state["phone"], code, state["phone_code_hash"]))
    except Exception:
        repo.update_account(state["account_id"], status="error", error="code_confirm_failed")
        return {"ok": False, "error": "code_confirm_failed"}, 500
    if result.get("password_required"):
        return {"ok": True, "data": {"password_required": True, "login_token": login_token}}
    return _activate_logged_in_account(user_id, state, result.get("me") or {})


def confirm_password_payload(user_id: str, login_token: str, password: str) -> dict:
    repo.cleanup_login_flows()
    state = repo.get_login_flow(login_token or "")
    if not state:
        return {"ok": False, "error": "invalid_login_token"}, 400
    if not password:
        return {"ok": False, "error": "password_required"}, 400
    try:
        result = _run(mtproto.confirm_password(state["session_name"], password))
    except Exception:
        repo.update_account(state["account_id"], status="error", error="password_confirm_failed")
        return {"ok": False, "error": "password_confirm_failed"}, 500
    return _activate_logged_in_account(user_id, state, result.get("me") or {})


def _activate_logged_in_account(user_id: str, state: dict, me: dict) -> dict:
    username = me.get("username") or ""
    first_name = me.get("first_name") or ""
    last_name = me.get("last_name") or ""
    label = " ".join(part for part in [first_name, last_name] if part).strip() or username or "Telegram account"
    account = repo.update_account(
        state["account_id"],
        label=label,
        username=username,
        status="active",
        connected_at=datetime.now(timezone.utc),
        error="",
        last_sync_at=datetime.now(timezone.utc),
    )
    repo.audit(user_id, "login_success", account_id=state["account_id"], payload={"username": username})
    repo.delete_login_flow(state.get("login_token") or "")
    return {"ok": True, "data": {"password_required": False, "account": _account_payload(account)}}


def disconnect_account_payload(user_id: str, account_id: str) -> dict:
    account = repo.get_account(account_id)
    if not account:
        return {"ok": False, "error": "account_not_found"}, 404
    repo.update_account(account_id, status="disconnected")
    repo.audit(user_id, "disconnect", account_id=account_id)
    return {"ok": True, "data": {"id": account_id}}


def delete_account_payload(user_id: str, account_id: str, delete_dialogs: bool = False) -> dict:
    account = repo.get_account(account_id)
    if not account:
        return {"ok": False, "error": "account_not_found"}, 404
    mtproto.delete_session_files(account.get("session_name") or "")
    if delete_dialogs:
        repo.delete_account(account_id)
    else:
        repo.soft_delete_account(account_id)
    repo.audit(user_id, "delete_account", account_id=account_id, payload={"delete_dialogs": bool(delete_dialogs)})
    return {"ok": True, "data": {"id": account_id, "deleted_dialogs": bool(delete_dialogs)}}


def sync_account_payload(user_id: str, account_id: str | None = None) -> dict:
    if not account_id:
        accounts = repo.list_active_accounts()
        if not accounts:
            return {"ok": False, "error": "account_not_connected"}, 404
        total = 0
        for account in accounts:
            result = _sync_one_account(user_id, account)
            if isinstance(result, tuple):
                result = result[0]
            if result.get("ok"):
                total += int((result.get("data") or {}).get("synced_dialogs") or 0)
        return {"ok": True, "data": {"synced_dialogs": total, "accounts": len(accounts)}}

    account = repo.get_account(account_id)
    if not account:
        return {"ok": False, "error": "account_not_connected"}, 404
    if account.get("status") != "active":
        return {"ok": False, "error": "account_not_active"}, 409
    return _sync_one_account(user_id, account)


def _sync_one_account(user_id: str, account: dict) -> dict:
    try:
        dialogs = _run(mtproto.sync_dialogs(account["session_name"]))
        connected_at = account.get("connected_at") or account.get("created_at")
        visible_dialogs = []
        for dialog in dialogs:
            if not dialog.get("is_private_user"):
                continue
            if str(dialog.get("peer_id") or "") == "777000":
                continue
            last_message_at = dialog.get("last_message_at")
            if not last_message_at or not connected_at:
                continue
            if last_message_at < connected_at:
                continue
            visible_dialogs.append(dialog)
            repo.upsert_dialog(
                str(account["id"]),
                dialog["peer_id"],
                dialog["title"],
                dialog["username"],
                dialog["last_message"],
                dialog["last_message_at"],
                dialog["unread_count"],
                dialog.get("avatar_url") or "",
            )
        repo.update_account(str(account["id"]), status="active", last_sync_at=datetime.now(timezone.utc), error="")
    except Exception:
        repo.update_account(str(account["id"]), error="sync_failed")
        return {"ok": False, "error": "sync_failed"}, 500
    repo.audit(user_id, "sync", account_id=str(account["id"]), payload={"dialogs": len(visible_dialogs), "scanned_dialogs": len(dialogs)})
    return {"ok": True, "data": {"synced_dialogs": len(visible_dialogs), "scanned_dialogs": len(dialogs)}}


def list_dialogs_payload(filter_name: str, account_id: str | None, q: str) -> dict:
    return {"ok": True, "data": [_dialog_payload(row) for row in repo.list_dialogs(filter_name, account_id, q)]}


def get_messages_payload(user_id: str, dialog_id: str) -> dict:
    dialog = repo.get_dialog(dialog_id)
    if not dialog:
        return {"ok": False, "error": "dialog_not_found"}, 404
    try:
        from app.plugins.telegram_aggregator import live_worker

        live_worker.mark_read(dialog["session_name"], dialog["peer_id"])
        repo.mark_dialog_read(dialog_id)
    except Exception:
        repo.mark_dialog_read(dialog_id)
    return {"ok": True, "data": [_message_payload(row) for row in repo.list_messages(dialog_id)]}


def send_message_payload(user_id: str, dialog_id: str, text: str) -> dict:
    text = (text or "").strip()
    if not text:
        return {"ok": False, "error": "message_empty"}, 400
    dialog = repo.get_dialog(dialog_id)
    if not dialog:
        return {"ok": False, "error": "dialog_not_found"}, 404
    if dialog.get("account_status") != "active":
        return {"ok": False, "error": "account_not_active"}, 409
    try:
        from app.plugins.telegram_aggregator import live_worker

        message = live_worker.send_message(dialog["session_name"], dialog["peer_id"], text)
        if not message:
            message = _run(mtproto.send_message(dialog["session_name"], dialog["peer_id"], text))
    except Exception:
        return {"ok": False, "error": "send_failed"}, 500
    row = repo.upsert_message(
        dialog_id,
        str(dialog["account_id"]),
        message["tg_message_id"],
        message["direction"],
        message["text"],
        message["sender_name"],
        message["status"],
        message["created_at"],
    )
    repo.upsert_dialog(
        str(dialog["account_id"]),
        dialog["peer_id"],
        dialog.get("title") or "",
        dialog.get("username") or "",
        message["text"],
        message["created_at"],
        int(dialog.get("unread_count") or 0),
        dialog.get("avatar_url") or "",
    )
    repo.audit(user_id, "send_message", account_id=str(dialog["account_id"]), dialog_id=dialog_id)
    return {"ok": True, "data": _message_payload(row)}


def mark_read_payload(user_id: str, dialog_id: str) -> dict:
    dialog = repo.get_dialog(dialog_id)
    if not dialog:
        return {"ok": False, "error": "dialog_not_found"}, 404
    try:
        from app.plugins.telegram_aggregator import live_worker

        if not live_worker.mark_read(dialog["session_name"], dialog["peer_id"]):
            _run(mtproto.mark_read(dialog["session_name"], dialog["peer_id"]))
    except Exception:
        pass
    row = repo.mark_dialog_read(dialog_id)
    repo.audit(user_id, "mark_read", account_id=str(dialog["account_id"]), dialog_id=dialog_id)
    return {"ok": True, "data": _dialog_payload(row)}


def assign_dialog_payload(user_id: str, dialog_id: str, operator_id: str | None) -> dict:
    row = repo.assign_dialog(dialog_id, operator_id)
    if not row:
        return {"ok": False, "error": "dialog_not_found"}, 404
    repo.audit(user_id, "assign", dialog_id=dialog_id, payload={"operator_id": operator_id})
    return {"ok": True, "data": _dialog_payload(row)}


def save_note_payload(user_id: str, dialog_id: str, text: str) -> dict:
    row = repo.save_internal_note(dialog_id, text)
    if not row:
        return {"ok": False, "error": "dialog_not_found"}, 404
    repo.audit(user_id, "save_note", dialog_id=dialog_id)
    return {"ok": True, "data": _dialog_payload(row)}
