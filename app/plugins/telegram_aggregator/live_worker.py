"""Telethon event listener for live Telegram Aggregator updates."""
from __future__ import annotations

import asyncio
import logging
import os
from pathlib import Path
import threading
from datetime import datetime, timedelta, timezone

from app.plugins.telegram_aggregator import mtproto_client as mtproto
from app.plugins.telegram_aggregator import media_storage
from app.plugins.telegram_aggregator import repository as repo

log = logging.getLogger(__name__)

_thread: threading.Thread | None = None
_started = False
_lock = threading.Lock()
_loop: asyncio.AbstractEventLoop | None = None
_clients_by_session: dict[str, object] = {}


def start_background_worker() -> None:
    if os.getenv("TGAGG_LIVE_WORKER", "1").strip().lower() in {"0", "false", "no"}:
        return
    global _thread, _started
    with _lock:
        if _started:
            return
        _started = True
        _thread = threading.Thread(target=_run_worker, name="tgagg-live-worker", daemon=True)
        _thread.start()


def _run_worker() -> None:
    global _loop
    try:
        loop = asyncio.new_event_loop()
        _loop = loop
        asyncio.set_event_loop(loop)
        loop.run_until_complete(_worker_loop())
    except Exception:
        log.exception("telegram aggregator live worker stopped")


async def _worker_loop() -> None:
    clients: dict[str, object] = {}
    last_cleanup_at = datetime.min.replace(tzinfo=timezone.utc)
    while True:
        try:
            active = repo.list_active_accounts()
            active_ids = {str(a["id"]) for a in active}

            for account_id, client in list(clients.items()):
                if account_id not in active_ids:
                    await _disconnect_client(client)
                    clients.pop(account_id, None)

            for account in active:
                account_id = str(account["id"])
                if account_id in clients:
                    continue
                client = await _connect_account(account)
                if client:
                    clients[account_id] = client
                    _clients_by_session[str(account["session_name"])] = client
            now = datetime.now(timezone.utc)
            if now - last_cleanup_at >= timedelta(minutes=5):
                _cleanup_expired_media()
                last_cleanup_at = now
        except Exception:
            log.exception("telegram aggregator worker refresh failed")
        await asyncio.sleep(10)


async def _disconnect_client(client) -> None:
    try:
        for session_name, item in list(_clients_by_session.items()):
            if item is client:
                _clients_by_session.pop(session_name, None)
        await client.disconnect()
    except Exception:
        pass


async def _connect_account(account: dict):
    try:
        client = await mtproto.make_client(account["session_name"])
        await client.connect()
        if not await client.is_user_authorized():
            await client.disconnect()
            repo.update_account(str(account["id"]), status="error", error="session_not_authorized")
            return None

        _, events = mtproto._telethon_events()

        @client.on(events.NewMessage(incoming=True))
        async def _on_new_message(event):
            await _handle_new_message(client, account, event)

        repo.audit(None, "live_listener_connected", account_id=str(account.get("id")))
        log.warning("telegram aggregator live listener connected account=%s", account.get("id"))
        return client
    except Exception:
        log.exception("telegram aggregator live listener connect failed account=%s", account.get("id"))
        return None


async def _handle_new_message(client, account: dict, event) -> None:
    try:
        msg = event.message
        created_at = getattr(msg, "date", None) or datetime.now(timezone.utc)
        connected_at = account.get("connected_at") or account.get("created_at")
        if connected_at and created_at < connected_at:
            return

        entity = await event.get_chat()
        if not mtproto.is_private_user(entity):
            return
        peer_id = str(getattr(entity, "id", "") or event.chat_id or "")
        if not peer_id or peer_id == "777000":
            return

        title = _entity_title(entity, peer_id)
        username = getattr(entity, "username", "") or ""
        text = getattr(msg, "message", "") or ""
        avatar_url = await mtproto.ensure_avatar(client, account["session_name"], peer_id, entity)
        media = await _extract_media(client, account, peer_id, msg)
        preview = text or _media_preview(media)
        existing = repo.get_dialog_by_peer(str(account["id"]), peer_id)
        dialog = repo.upsert_dialog(
            str(account["id"]),
            peer_id,
            title,
            username,
            preview,
            created_at,
            int((existing or {}).get("unread_count") or 0),
            avatar_url,
        )
        repo.upsert_message(
            str(dialog["id"]),
            str(account["id"]),
            int(msg.id),
            "in",
            text,
            title,
            "unread",
            created_at,
            media,
        )
        repo.increment_dialog_unread(str(dialog["id"]))
        repo.update_account(str(account["id"]), status="active", last_sync_at=datetime.now(timezone.utc), error="")
    except Exception:
        log.exception("telegram aggregator new message handler failed account=%s", account.get("id"))
    try:
        _cleanup_expired_media()
    except Exception:
        log.exception("telegram aggregator media cleanup failed")


def _entity_title(entity, fallback: str) -> str:
    return (
        " ".join(
            part
            for part in [getattr(entity, "first_name", "") or "", getattr(entity, "last_name", "") or ""]
            if part
        ).strip()
        or getattr(entity, "title", "")
        or getattr(entity, "username", "")
        or fallback
    )


def send_message(session_name: str, peer_id: str, text: str) -> dict | None:
    client = _clients_by_session.get(str(session_name))
    loop = _loop
    if not client or not loop:
        return None
    future = asyncio.run_coroutine_threadsafe(_send_message(client, peer_id, text), loop)
    return future.result(timeout=20)


async def _send_message(client, peer_id: str, text: str) -> dict:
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


async def _extract_media(client, account: dict, peer_id: str, msg) -> dict:
    if not getattr(msg, "media", None):
        return {}
    media_type = _classify_media(msg)
    file_obj = getattr(msg, "file", None)
    size = int(getattr(file_obj, "size", 0) or 0)
    mime = getattr(file_obj, "mime_type", "") or ""
    name = getattr(file_obj, "name", "") or ""
    ext = getattr(file_obj, "ext", "") or _ext_from_mime(mime)
    meta = {
        "telegram_media": msg.media.__class__.__name__,
        "emoji": getattr(file_obj, "emoji", "") or "",
        "duration": getattr(file_obj, "duration", None),
        "width": getattr(file_obj, "width", None),
        "height": getattr(file_obj, "height", None),
    }
    expires_at = None
    should_download = True
    if media_type in {"video", "video_note"}:
        expires_at = datetime.now(timezone.utc) + timedelta(days=7)
        if size > media_storage.VIDEO_MAX_BYTES:
            should_download = False
            meta["skipped_reason"] = "video_too_large"
            meta["limit_bytes"] = media_storage.VIDEO_MAX_BYTES
    path_url = ""
    if should_download:
        path = media_storage.build_media_path(str(account["id"]), peer_id, int(msg.id), ext)
        try:
            downloaded = await client.download_media(msg, file=str(path))
            if downloaded:
                path_url = media_storage.media_url(Path(downloaded))
                try:
                    size = Path(downloaded).stat().st_size
                except Exception:
                    pass
        except Exception:
            log.exception("telegram aggregator media download failed account=%s message=%s", account.get("id"), getattr(msg, "id", ""))
            meta["skipped_reason"] = "download_failed"
    return {
        "type": media_type,
        "url": path_url,
        "mime": mime,
        "size": size,
        "name": name,
        "meta": meta,
        "expires_at": expires_at,
    }


def _classify_media(msg) -> str:
    file_obj = getattr(msg, "file", None)
    mime = (getattr(file_obj, "mime_type", "") or "").lower()
    if getattr(msg, "photo", None):
        return "photo"
    if getattr(msg, "voice", None):
        return "voice"
    if getattr(msg, "video_note", None):
        return "video_note"
    if getattr(msg, "sticker", None):
        return "sticker"
    if getattr(msg, "gif", None):
        return "gif"
    if getattr(msg, "video", None) or mime.startswith("video/"):
        return "video"
    if getattr(msg, "audio", None):
        return "audio"
    if getattr(msg, "document", None):
        return "document"
    return "media"


def _ext_from_mime(mime: str) -> str:
    if not mime:
        return ""
    return {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "audio/ogg": ".ogg",
        "audio/mpeg": ".mp3",
        "video/mp4": ".mp4",
        "application/x-tgsticker": ".tgs",
    }.get(mime.lower(), "")


def _media_preview(media: dict) -> str:
    media_type = media.get("type") or "media"
    if media.get("meta", {}).get("skipped_reason") == "video_too_large":
        return "[video > 10 MB]"
    return {
        "photo": "[photo]",
        "voice": "[voice]",
        "video_note": "[round video]",
        "video": "[video]",
        "sticker": "[sticker]",
        "gif": "[gif]",
        "audio": "[audio]",
        "document": "[file]",
    }.get(media_type, "[media]")


def _cleanup_expired_media() -> None:
    root = media_storage.media_root().resolve()
    for row in repo.list_expired_media():
        url = row.get("media_url") or ""
        prefix = "/telegram-aggregator/media/"
        if url.startswith(prefix):
            path = (root / url[len(prefix):]).resolve()
            if str(path).startswith(str(root)) and path.exists():
                try:
                    path.unlink()
                except OSError:
                    pass
        repo.clear_message_media(str(row["id"]))


def mark_read(session_name: str, peer_id: str) -> bool:
    client = _clients_by_session.get(str(session_name))
    loop = _loop
    if not client or not loop:
        return False
    future = asyncio.run_coroutine_threadsafe(_mark_read(client, peer_id), loop)
    future.result(timeout=10)
    return True


async def _mark_read(client, peer_id: str) -> None:
    entity = await client.get_entity(int(peer_id))
    await client.send_read_acknowledge(entity)
