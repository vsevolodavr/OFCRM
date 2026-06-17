"""Stream LLM output to Telegram via Rich Message drafts and final delivery."""
from __future__ import annotations

import asyncio
import logging
import random
import time

from app.bot.keyboards import MINI_APP_URL, MINI_APP_VERSION
from app.config import LLM_DRAFT_INTERVAL_MS, LLM_RICH_ENABLED, LLM_STREAMING_ENABLED
from app.plugins.llm_assistant.format import build_rich_payload, prepare_rich_markdown, rich_to_html_fallback, split_plain_chunks
from app.plugins.llm_assistant.telegram_delivery import (
    TelegramApiError,
    miniapp_reply_markup,
    send_message_draft,
    send_message_text,
    send_rich_draft,
    send_rich_message,
)

logger = logging.getLogger(__name__)

_DRAFT_PREVIEW_CHARS = 8000
_THINKING_TEXTS = (
    "Думаю…",
    "Ща подумаю…",
    "Ну типа думаю",
    "Пытаюсь думать",
    "Мозг грузится…",
    "Подожди, думаю",
    "Ща разберусь… наверное",
    "Думаю как могу",
    "Вроде думаю",
    "Ищу мысль…",
    "Мысль где-то рядом",
    "Кумекаю",
    "Шевелю извилинами",
    "Ворочаю мыслями",
    "Ковыряюсь в мыслях",
    "Перебираю варианты",
    "Думаю думу",
    "В лёгком ступоре",
    "В процессе осмысления",
    "Мозг скрипит",
    "Ищу смысл между строк",
)


def _miniapp_url() -> str:
    sep = "&" if "?" in MINI_APP_URL else "?"
    return f"{MINI_APP_URL}{sep}v={MINI_APP_VERSION}"


def _thinking_html() -> str:
    return f"<tg-thinking>{random.choice(_THINKING_TEXTS)}</tg-thinking>"


class RichResponseDeliverer:
    """Accumulates model text and pushes Telegram drafts with fallbacks."""

    def __init__(
        self,
        chat_id: int,
        draft_id: int,
        *,
        reply_to_message_id: int | None = None,
        with_miniapp_button: bool = False,
    ):
        self.chat_id = int(chat_id)
        self.draft_id = max(1, int(draft_id))
        self.reply_to_message_id = reply_to_message_id
        self.with_miniapp_button = with_miniapp_button
        self._buffer = ""
        self._last_draft_at = 0.0
        self._rich_draft_ok: bool | None = None
        self._plain_draft_ok: bool | None = None
        self._first_draft_sent = False
        self._push_task: asyncio.Task | None = None
        self.delivery_mode = "unknown"

    async def start_thinking(self) -> None:
        if not LLM_RICH_ENABLED:
            await self._start_plain_thinking()
            return
        try:
            await send_rich_draft(self.chat_id, self.draft_id, html=_thinking_html())
            self._rich_draft_ok = True
        except TelegramApiError as exc:
            logger.warning("rich thinking draft unavailable: %s", exc.description)
            self._rich_draft_ok = False
            await self._start_plain_thinking()

    async def _start_plain_thinking(self) -> None:
        try:
            await send_message_draft(self.chat_id, self.draft_id, "")
            self._plain_draft_ok = True
        except TelegramApiError as exc:
            logger.warning("plain thinking draft unavailable: %s", exc.description)
            self._plain_draft_ok = False

    async def feed(self, chunk: str) -> None:
        if not chunk:
            return
        self._buffer += chunk
        if not LLM_STREAMING_ENABLED:
            return

        now = time.monotonic()
        if not self._first_draft_sent:
            self._first_draft_sent = True
            self._schedule_draft_push(now)
            return

        if (now - self._last_draft_at) * 1000 < LLM_DRAFT_INTERVAL_MS:
            return
        self._schedule_draft_push(now)

    def _schedule_draft_push(self, now: float | None = None) -> None:
        self._last_draft_at = now or time.monotonic()
        if self._push_task and not self._push_task.done():
            return
        self._push_task = asyncio.create_task(self._push_stream_draft())

    async def _push_stream_draft(self) -> None:
        preview = prepare_rich_markdown(self._buffer)[:_DRAFT_PREVIEW_CHARS]
        if not preview:
            return
        await self._push_payload({"markdown": preview})

    async def finish(self, raw_text: str | None = None) -> str:
        if raw_text is not None:
            self._buffer = raw_text
        if self._push_task and not self._push_task.done():
            try:
                await self._push_task
            except Exception:
                pass
        payload = build_rich_payload(self._buffer)
        preview = payload.get("markdown") or payload.get("html") or prepare_rich_markdown(self._buffer)
        if not preview:
            preview = "Не удалось сформировать ответ."
            payload = {"markdown": preview}
        if LLM_STREAMING_ENABLED and self._buffer:
            await self._push_payload(payload)
        await self._send_final(payload)
        return preview

    async def send_once(self, raw_text: str) -> str:
        self._buffer = raw_text
        return await self.finish(raw_text)

    async def _push_payload(self, payload: dict[str, str]) -> None:
        if LLM_RICH_ENABLED and self._rich_draft_ok is not False:
            try:
                await send_rich_draft(
                    self.chat_id,
                    self.draft_id,
                    markdown=payload.get("markdown"),
                    html=payload.get("html"),
                )
                self._rich_draft_ok = True
                return
            except TelegramApiError as exc:
                logger.warning("rich draft failed, fallback to plain draft: %s", exc.description)
                self._rich_draft_ok = False

        preview = payload.get("markdown") or payload.get("html") or ""
        if self._plain_draft_ok is not False and preview:
            try:
                await send_message_draft(self.chat_id, self.draft_id, preview[:4096])
                self._plain_draft_ok = True
            except TelegramApiError as exc:
                logger.warning("plain draft failed: %s", exc.description)
                self._plain_draft_ok = False

    async def _send_final(self, payload: dict[str, str]) -> None:
        markup = miniapp_reply_markup(_miniapp_url()) if self.with_miniapp_button else None
        if LLM_RICH_ENABLED:
            try:
                await send_rich_message(
                    self.chat_id,
                    markdown=payload.get("markdown"),
                    html=payload.get("html"),
                    reply_to_message_id=self.reply_to_message_id,
                    reply_markup=markup,
                )
                self.delivery_mode = "rich"
                return
            except TelegramApiError as exc:
                logger.warning("sendRichMessage failed, fallback to HTML: %s", exc.description)

        html = rich_to_html_fallback(self._buffer)
        try:
            await send_message_text(
                self.chat_id,
                html,
                parse_mode="HTML",
                reply_to_message_id=self.reply_to_message_id,
                reply_markup=markup,
            )
            self.delivery_mode = "html"
            return
        except TelegramApiError as exc:
            logger.warning("HTML sendMessage failed, fallback to plain: %s", exc.description)

        plain = payload.get("markdown") or prepare_rich_markdown(self._buffer)
        for idx, chunk in enumerate(split_plain_chunks(plain)):
            await send_message_text(
                self.chat_id,
                chunk,
                reply_to_message_id=self.reply_to_message_id if idx == 0 else None,
                reply_markup=markup if idx == 0 else None,
            )
        self.delivery_mode = "plain"
