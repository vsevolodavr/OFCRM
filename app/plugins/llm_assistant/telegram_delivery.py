"""Raw Telegram Bot API calls for rich messages (Bot API 10.1+)."""
from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import BOT_TOKEN

logger = logging.getLogger(__name__)

_API_BASE = "https://api.telegram.org/bot{token}/{method}"
_THINKING_HTML = "<tg-thinking>Думаю…</tg-thinking>"


class TelegramApiError(Exception):
    """Telegram Bot API returned ok=false."""

    def __init__(self, method: str, description: str, error_code: int | None = None):
        self.method = method
        self.description = description
        self.error_code = error_code
        super().__init__(f"{method}: {description}")


async def call_api(method: str, payload: dict[str, Any]) -> dict[str, Any]:
    if not BOT_TOKEN:
        raise TelegramApiError(method, "missing_bot_token")

    url = _API_BASE.format(token=BOT_TOKEN, method=method)
    timeout = httpx.Timeout(connect=10.0, read=30.0, write=30.0, pool=10.0)
    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.post(url, json=payload)
        try:
            data = resp.json()
        except Exception as exc:
            raise TelegramApiError(method, f"invalid_json status={resp.status_code}") from exc

    if not data.get("ok"):
        raise TelegramApiError(
            method,
            str(data.get("description") or "unknown_error"),
            data.get("error_code"),
        )
    return data


def _rich_payload(
    *,
    markdown: str | None = None,
    html: str | None = None,
) -> dict[str, Any]:
    if html is not None:
        return {"html": html}
    if markdown is not None:
        return {"markdown": markdown}
    return {"html": _THINKING_HTML}


async def send_rich_draft(
    chat_id: int,
    draft_id: int,
    *,
    markdown: str | None = None,
    html: str | None = None,
) -> bool:
    payload = {
        "chat_id": chat_id,
        "draft_id": draft_id,
        "rich_message": _rich_payload(markdown=markdown, html=html),
    }
    await call_api("sendRichMessageDraft", payload)
    return True


async def send_rich_message(
    chat_id: int,
    *,
    markdown: str | None = None,
    html: str | None = None,
    reply_to_message_id: int | None = None,
    reply_markup: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "rich_message": _rich_payload(markdown=markdown, html=html),
    }
    if reply_to_message_id:
        payload["reply_parameters"] = {"message_id": reply_to_message_id}
    if reply_markup:
        payload["reply_markup"] = reply_markup
    data = await call_api("sendRichMessage", payload)
    return data.get("result") or {}


async def send_message_draft(
    chat_id: int,
    draft_id: int,
    text: str,
    *,
    parse_mode: str | None = None,
) -> bool:
    payload: dict[str, Any] = {
        "chat_id": chat_id,
        "draft_id": draft_id,
        "text": text,
    }
    if parse_mode:
        payload["parse_mode"] = parse_mode
    await call_api("sendMessageDraft", payload)
    return True


async def send_message_text(
    chat_id: int,
    text: str,
    *,
    parse_mode: str | None = None,
    reply_to_message_id: int | None = None,
    reply_markup: dict[str, Any] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {"chat_id": chat_id, "text": text}
    if parse_mode:
        payload["parse_mode"] = parse_mode
    if reply_to_message_id:
        payload["reply_parameters"] = {"message_id": reply_to_message_id}
    if reply_markup:
        payload["reply_markup"] = reply_markup
    data = await call_api("sendMessage", payload)
    return data.get("result") or {}


def miniapp_reply_markup(url: str, *, button_text: str = "Открыть приложение") -> dict[str, Any]:
    return {
        "inline_keyboard": [
            [
                {
                    "text": button_text,
                    "web_app": {"url": url},
                    "style": "primary",
                }
            ]
        ]
    }
