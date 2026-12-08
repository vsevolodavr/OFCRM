"""LLM assistant plugin for owner Telegram chat (ChatGPT-style)."""
from __future__ import annotations

from app.config import LLM_ASSISTANT_ENABLED


def enabled() -> bool:
    return bool(LLM_ASSISTANT_ENABLED)


def register_bot_handlers(add) -> None:
    if not enabled():
        return
    from telegram.ext import CommandHandler, MessageHandler, filters

    from app.plugins.llm_assistant.filters import AI_ELIGIBLE, AI_VOICE_ELIGIBLE
    from app.plugins.llm_assistant.handler import (
        handle_ai_message,
        handle_ai_new_chat,
        handle_ai_voice_message,
    )

    add(CommandHandler("new", handle_ai_new_chat))
    add(CommandHandler("ai_new", handle_ai_new_chat))
    add(MessageHandler(filters.TEXT & ~filters.COMMAND & AI_ELIGIBLE, handle_ai_message))
    add(MessageHandler(filters.VOICE & AI_VOICE_ELIGIBLE, handle_ai_voice_message))
