"""Conversation memory for the Telegram LLM assistant (ChatGPT-style multi-turn)."""
from __future__ import annotations

import time
from typing import Any

from app.config import LLM_HISTORY_MAX_CHARS, LLM_HISTORY_MAX_TURNS, LLM_SNAPSHOT_TTL_SEC

HISTORY_KEY = "llm_assistant_history"
SNAPSHOT_JSON_KEY = "llm_assistant_snapshot_json"
SNAPSHOT_AT_KEY = "llm_assistant_snapshot_at"

_FOLLOWUP_HINTS = (
    "а ",
    "а?",
    "а,",
    "это ",
    "она ",
    "он ",
    "они ",
    "там ",
    "сравни",
    "ещё",
    "eще",
    "еще ",
    "подроб",
    "почему",
    "откуда",
    "сколько",
    "какой",
    "какая",
    "какие",
    "у него",
    "у неё",
    "у нее",
    "у них",
    "по ней",
    "по нему",
    "по ним",
    "расскажи",
    "уточни",
    "разбери",
    "объясни",
    "покажи",
    "найди в данных",
    "обнови",
)


def clear_session(user_data: dict[str, Any] | None) -> None:
    if not user_data:
        return
    user_data.pop(HISTORY_KEY, None)
    user_data.pop(SNAPSHOT_JSON_KEY, None)
    user_data.pop(SNAPSHOT_AT_KEY, None)


def get_history(user_data: dict[str, Any] | None) -> list[dict[str, str]]:
    rows = (user_data or {}).get(HISTORY_KEY) or []
    if not isinstance(rows, list):
        return []
    out: list[dict[str, str]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        role = str(row.get("role") or "").strip()
        content = str(row.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            out.append({"role": role, "content": content})
    return out


def append_turn(user_data: dict[str, Any] | None, *, user: str, assistant: str) -> None:
    if user_data is None:
        return
    history = get_history(user_data)
    history.append({"role": "user", "content": user.strip()})
    history.append({"role": "assistant", "content": assistant.strip()})
    user_data[HISTORY_KEY] = trim_history(history)


def trim_history(history: list[dict[str, str]]) -> list[dict[str, str]]:
    max_turns = max(1, int(LLM_HISTORY_MAX_TURNS or 12))
    max_chars = max(500, int(LLM_HISTORY_MAX_CHARS or 12000))
    trimmed = list(history or [])
    while len(trimmed) > max_turns * 2:
        trimmed = trimmed[2:]
    while trimmed and sum(len(x.get("content") or "") for x in trimmed) > max_chars:
        trimmed = trimmed[2:]
    return trimmed


def cached_snapshot_json(user_data: dict[str, Any] | None) -> str | None:
    if not user_data:
        return None
    raw = user_data.get(SNAPSHOT_JSON_KEY)
    if not isinstance(raw, str) or not raw.strip() or raw.strip() == "{}":
        return None
    at = float(user_data.get(SNAPSHOT_AT_KEY) or 0)
    ttl = max(15, int(LLM_SNAPSHOT_TTL_SEC or 120))
    if at <= 0 or (time.time() - at) > ttl:
        return None
    return raw


def store_snapshot_json(user_data: dict[str, Any] | None, snapshot_json: str) -> None:
    if user_data is None:
        return
    user_data[SNAPSHOT_JSON_KEY] = snapshot_json or "{}"
    user_data[SNAPSHOT_AT_KEY] = time.time()


def looks_like_followup(question: str, history: list[dict[str, str]]) -> bool:
    if not history:
        return False
    q = (question or "").strip().lower()
    if not q:
        return False
    if len(q) <= 140 and any(hint in q for hint in _FOLLOWUP_HINTS):
        return True
    return len(q) <= 48 and "?" in q


def should_refresh_snapshot(question: str) -> bool:
    q = (question or "").strip().lower()
    return any(x in q for x in ("обнови данные", "свежие данные", "актуальные данные", "refresh data"))
