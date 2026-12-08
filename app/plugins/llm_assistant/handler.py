"""Telegram message handler for the LLM assistant."""
from __future__ import annotations

import asyncio
import logging

from telegram import Update
from telegram.constants import ChatAction
from telegram.ext import ContextTypes

from app.config import LLM_RICH_ENABLED, LLM_STREAMING_ENABLED, LLM_WEB_SEARCH_ENABLED
from app.plugins.llm_assistant.compress import snapshot_to_json
from app.plugins.llm_assistant.context import build_snapshot, should_attach_app_context
from app.plugins.llm_assistant.format import split_plain_chunks
from app.plugins.llm_assistant.llm_client import (
    LLMClientError,
    complete_chat,
    complete_chat_with_web_search,
    stream_chat,
)
from app.plugins.llm_assistant.memory import (
    append_turn,
    cached_snapshot_json,
    clear_session,
    get_history,
    should_refresh_snapshot,
    store_snapshot_json,
)
from app.plugins.llm_assistant.permissions import resolve_ai_scope
from app.plugins.llm_assistant.prompts import SYSTEM_PROMPT, build_user_prompt
from app.plugins.llm_assistant.rate_limit import allow as rate_allow
from app.plugins.llm_assistant.streaming import RichResponseDeliverer
from app.plugins.llm_assistant.transcribe import TranscriptionError, download_voice_bytes, transcribe_voice

logger = logging.getLogger(__name__)

_UNAVAILABLE = "Ассистент временно недоступен. Попробуйте позже."
_BUSY = "Подождите — предыдущий запрос ещё обрабатывается."
_RATE_LIMIT = "Слишком много запросов. Подождите минуту и попробуйте снова."
_TRANSCRIPTION_FAILED = (
    "Не удалось распознать голосовое сообщение. Попробуйте ещё раз или напишите текстом."
)
_NEW_CHAT_OK = "Новый диалог. История очищена — можно писать как в новом чате ChatGPT."
_LOCK_KEY = "llm_assistant_busy"
_WEB_HINTS = (
    "в интернете",
    "в интернете?",
    "в инете",
    "найди",
    "найти",
    "поищи",
    "поиск",
    "погугли",
    "загугли",
    "свеж",
    "актуаль",
    "последн",
    "новост",
    "сейчас",
    "сегодня",
    "текущ",
    "ссылк",
    "источник",
)


async def _legacy_reply(message, text: str) -> None:
    for idx, chunk in enumerate(split_plain_chunks(text)):
        await message.reply_text(chunk, reply_to_message_id=message.message_id if idx == 0 else None)


async def _resolve_context_json(scope, question: str, user_data) -> str:
    history = get_history(user_data)
    if not should_attach_app_context(question, history):
        return "{}"

    force_refresh = should_refresh_snapshot(question) or cached_snapshot_json(user_data) is None
    if not force_refresh:
        cached = cached_snapshot_json(user_data)
        if cached:
            return cached

    try:
        snapshot_json = await asyncio.to_thread(
            lambda: snapshot_to_json(
                build_snapshot(scope, question=question, force_refresh=force_refresh)
            )
        )
    except Exception:
        logger.exception("llm assistant context build failed")
        return cached_snapshot_json(user_data) or "{}"

    store_snapshot_json(user_data, snapshot_json)
    return snapshot_json


def _needs_web_search(question: str) -> bool:
    q = (question or "").strip().lower()
    if not q or not LLM_WEB_SEARCH_ENABLED:
        return False
    return any(hint in q for hint in _WEB_HINTS)


def _new_deliverer(message) -> RichResponseDeliverer:
    return RichResponseDeliverer(
        message.chat_id,
        message.message_id,
        reply_to_message_id=message.message_id,
        with_miniapp_button=False,
    )


async def _prepare_ai_request(message, ctx, telegram_id: int):
    _, scope = resolve_ai_scope(telegram_id)
    if not scope:
        return None

    if ctx.user_data.get(_LOCK_KEY):
        await message.reply_text(_BUSY)
        return None

    if not rate_allow(telegram_id):
        await message.reply_text(_RATE_LIMIT)
        return None

    ctx.user_data[_LOCK_KEY] = True
    deliverer = _new_deliverer(message)
    await ctx.bot.send_chat_action(chat_id=message.chat_id, action=ChatAction.TYPING)
    await deliverer.start_thinking()
    return scope, deliverer


async def _process_ai_question(
    question: str,
    *,
    message,
    ctx,
    scope,
    telegram_id: int,
    deliverer: RichResponseDeliverer,
) -> None:
    user_data = ctx.user_data
    history = get_history(user_data)
    context_json = await _resolve_context_json(scope, question, user_data)
    user_prompt = build_user_prompt(question, context_json)

    try:
        if _needs_web_search(question):
            raw = await complete_chat_with_web_search(SYSTEM_PROMPT, user_prompt)
            answer = await deliverer.send_once(raw)
        elif LLM_RICH_ENABLED and LLM_STREAMING_ENABLED:
            parts: list[str] = []
            try:
                async for piece in stream_chat(SYSTEM_PROMPT, user_prompt, history=history):
                    parts.append(piece)
                    await deliverer.feed(piece)
            except LLMClientError:
                logger.warning("llm stream failed telegram_id=%s, fallback complete", telegram_id)
                parts = []
            if parts:
                answer = await deliverer.finish("".join(parts))
            else:
                raw = await complete_chat(SYSTEM_PROMPT, user_prompt, history=history)
                answer = await deliverer.send_once(raw)
        elif LLM_RICH_ENABLED:
            raw = await complete_chat(SYSTEM_PROMPT, user_prompt, history=history)
            answer = await deliverer.send_once(raw)
        else:
            raw = await complete_chat(SYSTEM_PROMPT, user_prompt, history=history)
            await _legacy_reply(message, raw)
            answer = raw
            deliverer.delivery_mode = "legacy"
    except LLMClientError:
        logger.warning(
            "llm assistant unavailable telegram_id=%s q_len=%s",
            telegram_id,
            len(question),
        )
        await message.reply_text(_UNAVAILABLE)
        return

    append_turn(user_data, user=question, assistant=answer)

    logger.warning(
        "llm assistant ok telegram_id=%s q_len=%s a_len=%s ctx_bytes=%s history=%s delivery=%s",
        telegram_id,
        len(question),
        len(answer),
        len(context_json.encode("utf-8")),
        len(history),
        deliverer.delivery_mode,
    )


async def handle_ai_message(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    user = update.effective_user
    if not message or not user or not message.text:
        return

    telegram_id = int(user.id)
    question = message.text.strip()
    prepared = await _prepare_ai_request(message, ctx, telegram_id)
    if not prepared:
        return
    scope, deliverer = prepared

    try:
        await _process_ai_question(
            question,
            message=message,
            ctx=ctx,
            scope=scope,
            telegram_id=telegram_id,
            deliverer=deliverer,
        )
    except Exception:
        logger.exception("llm assistant failed telegram_id=%s q_len=%s", telegram_id, len(question))
        await message.reply_text(_UNAVAILABLE)
    finally:
        ctx.user_data.pop(_LOCK_KEY, None)


async def handle_ai_voice_message(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    message = update.effective_message
    user = update.effective_user
    if not message or not user or not message.voice:
        return

    telegram_id = int(user.id)
    prepared = await _prepare_ai_request(message, ctx, telegram_id)
    if not prepared:
        return
    scope, deliverer = prepared

    try:
        audio_bytes = await download_voice_bytes(ctx.bot, message.voice)
        question = await transcribe_voice(audio_bytes)
        await _process_ai_question(
            question,
            message=message,
            ctx=ctx,
            scope=scope,
            telegram_id=telegram_id,
            deliverer=deliverer,
        )
    except TranscriptionError:
        logger.warning("llm assistant transcription failed telegram_id=%s", telegram_id)
        await message.reply_text(_TRANSCRIPTION_FAILED)
    except Exception:
        logger.exception("llm assistant voice failed telegram_id=%s", telegram_id)
        await message.reply_text(_UNAVAILABLE)
    finally:
        ctx.user_data.pop(_LOCK_KEY, None)


async def handle_ai_new_chat(update: Update, ctx: ContextTypes.DEFAULT_TYPE) -> None:
    user = update.effective_user
    message = update.effective_message
    if not user or not message:
        return
    from app.plugins.llm_assistant.permissions import can_use_ai

    if not can_use_ai(int(user.id)):
        return
    clear_session(ctx.user_data)
    await message.reply_text(_NEW_CHAT_OK)
