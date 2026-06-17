"""Telegram filters for the LLM assistant handler."""
from __future__ import annotations

import re

from telegram.ext import filters

from app.bot.keyboards import BROWSER_LOGIN_BTN, VIEW_AS_BTN
from app.plugins.llm_assistant.permissions import can_use_ai

_RESERVED = re.compile(
    rf"^({re.escape(BROWSER_LOGIN_BTN)}|{re.escape(VIEW_AS_BTN)}|Рассылка|Broadcast|📢)$"
)


class AiEligibleFilter(filters.MessageFilter):
    def filter(self, message):
        if not message or not message.text:
            return False
        text = message.text.strip()
        if _RESERVED.match(text):
            return False
        user = message.from_user
        if not user:
            return False
        return can_use_ai(user.id)


AI_ELIGIBLE = AiEligibleFilter()


class AiVoiceEligibleFilter(filters.MessageFilter):
    def filter(self, message):
        if not message or not message.voice:
            return False
        user = message.from_user
        if not user:
            return False
        return can_use_ai(user.id)


AI_VOICE_ELIGIBLE = AiVoiceEligibleFilter()
