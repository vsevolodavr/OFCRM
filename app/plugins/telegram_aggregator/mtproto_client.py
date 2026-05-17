"""Telethon wrapper for Telegram Aggregator user sessions."""
from __future__ import annotations

import os
import glob
from pathlib import Path


class TelegramAggregatorConfigError(RuntimeError):
    pass


class TelegramAggregatorDependencyError(RuntimeError):
    pass


def _telethon():
    try:
        from telethon import TelegramClient
        from telethon.errors import SessionPasswordNeededError
    except Exception as exc:
        raise TelegramAggregatorDependencyError("telethon_not_installed") from exc
    return TelegramClient, SessionPasswordNeededError


def _telethon_events():
    try:
        from telethon import events
    except Exception as exc:
        raise TelegramAggregatorDependencyError("telethon_not_installed") from exc
    return None, events


def is_private_user(entity) -> bool:
    return entity.__class__.__name__ == "User" and not bool(getattr(entity, "bot", False))


def api_credentials() -> tuple[int, str]:
    api_id = os.getenv("TG_AGG_API_ID", "").strip()
    api_hash = os.getenv("TG_AGG_API_HASH", "").strip()
    if not api_id or not api_hash:
        raise TelegramAggregatorConfigError("telegram_api_not_configured")
    return int(api_id), api_hash


def sessions_dir() -> Path:
    root = Path(os.getenv("TG_AGG_SESSION_DIR", Path.cwd() / "storage" / "telegram_aggregator" / "sessions"))
    root.mkdir(parents=True, exist_ok=True)
    return root


def avatars_dir() -> Path:
    root = Path(os.getenv("TG_AGG_AVATAR_DIR", Path.cwd() / "storage" / "telegram_aggregator" / "avatars"))
    root.mkdir(parents=True, exist_ok=True)
    return root


def session_path(session_name: str) -> str:
    safe = "".join(ch for ch in session_name if ch.isalnum() or ch in ("_", "-"))
    return str(sessions_dir() / safe)


def delete_session_files(session_name: str) -> None:
    base = session_path(session_name)
    for path in glob.glob(base + "*"):
        try:
            os.remove(path)
        except FileNotFoundError:
            pass


def mask_phone(phone: str) -> str:
    digits = "".join(ch for ch in str(phone or "") if ch.isdigit())
    if len(digits) < 4:
        return "+*** *** *** ** **"
    return "+*** *** *** " + digits[-4:-2] + " " + digits[-2:]


async def make_client(session_name: str):
    TelegramClient, _ = _telethon()
    api_id, api_hash = api_credentials()
    return TelegramClient(session_path(session_name), api_id, api_hash)


async def ensure_avatar(client, session_name: str, peer_id: str, entity) -> str:
    try:
        avatar_path = avatars_dir() / f"{session_name}_{peer_id}.jpg"
        if avatar_path.exists():
            return f"/telegram-aggregator/avatars/{avatar_path.name}"
        downloaded = await client.download_profile_photo(entity, file=str(avatar_path))
        if downloaded:
            return f"/telegram-aggregator/avatars/{avatar_path.name}"
    except Exception:
        return ""
    return ""


async def start_login(session_name: str, phone: str):
    client = await make_client(session_name)
    await client.connect()
    sent = await client.send_code_request(phone)
    await client.disconnect()
    return sent.phone_code_hash


async def confirm_code(session_name: str, phone: str, code: str, phone_code_hash: str):
    TelegramClient, SessionPasswordNeededError = _telethon()
    client = await make_client(session_name)
    await client.connect()
    try:
        try:
            await client.sign_in(phone=phone, code=code, phone_code_hash=phone_code_hash)
        except SessionPasswordNeededError:
            return {"password_required": True}
        me = await client.get_me()
        return {"password_required": False, "me": _user_payload(me)}
    finally:
        await client.disconnect()


async def confirm_password(session_name: str, password: str):
    client = await make_client(session_name)
    await client.connect()
    try:
        await client.sign_in(password=password)
        me = await client.get_me()
        return {"me": _user_payload(me)}
    finally:
        await client.disconnect()


async def sync_dialogs(session_name: str, limit: int = 200) -> list[dict]:
    client = await make_client(session_name)
    await client.connect()
    try:
        dialogs = []
        async for dialog in client.iter_dialogs(limit=limit):
            entity = dialog.entity
            if getattr(entity, "broadcast", False):
                continue
            message = dialog.message
            peer_id = str(dialog.id)
            title = getattr(dialog, "name", "") or getattr(entity, "first_name", "") or getattr(entity, "title", "") or peer_id
            username = getattr(entity, "username", "") or ""
            avatar_url = await ensure_avatar(client, session_name, peer_id, entity)
            dialogs.append(
                {
                    "peer_id": peer_id,
                    "is_private_user": is_private_user(entity),
                    "title": title,
                    "username": username,
                    "avatar_url": avatar_url,
                    "unread_count": int(getattr(dialog, "unread_count", 0) or 0),
                    "last_message": getattr(message, "message", "") if message else "",
                    "last_message_at": getattr(message, "date", None) if message else None,
                }
            )
        return dialogs
    finally:
        await client.disconnect()


async def sync_messages(session_name: str, peer_id: str, limit: int = 50) -> list[dict]:
    client = await make_client(session_name)
    await client.connect()
    try:
        entity = await client.get_entity(int(peer_id))
        me = await client.get_me()
        messages = []
        async for msg in client.iter_messages(entity, limit=limit):
            text = getattr(msg, "message", "") or ""
            direction = "out" if bool(getattr(msg, "out", False)) else "in"
            sender_name = "Me" if direction == "out" else ""
            messages.append(
                {
                    "tg_message_id": int(msg.id),
                    "direction": direction,
                    "text": text,
                    "sender_name": sender_name or getattr(entity, "first_name", "") or getattr(entity, "title", "") or str(peer_id),
                    "status": "sent" if direction == "out" else "read",
                    "created_at": getattr(msg, "date", None),
                }
            )
        return list(reversed(messages))
    finally:
        await client.disconnect()


async def send_message(session_name: str, peer_id: str, text: str) -> dict:
    client = await make_client(session_name)
    await client.connect()
    try:
        entity = await client.get_entity(int(peer_id))
        msg = await client.send_message(entity, text)
        return {
            "tg_message_id": int(msg.id),
            "direction": "out",
            "text": getattr(msg, "message", "") or text,
            "sender_name": "Me",
            "status": "sent",
            "created_at": getattr(msg, "date", None),
        }
    finally:
        await client.disconnect()


async def mark_read(session_name: str, peer_id: str) -> None:
    client = await make_client(session_name)
    await client.connect()
    try:
        entity = await client.get_entity(int(peer_id))
        await client.send_read_acknowledge(entity)
    finally:
        await client.disconnect()


def _user_payload(user) -> dict:
    return {
        "id": str(getattr(user, "id", "")),
        "username": getattr(user, "username", "") or "",
        "first_name": getattr(user, "first_name", "") or "",
        "last_name": getattr(user, "last_name", "") or "",
        "phone": getattr(user, "phone", "") or "",
    }
