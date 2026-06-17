"""Thin async client for the OpenAI Chat Completions API."""
from __future__ import annotations

import logging

import httpx

from app.config import OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_MODEL, OPENAI_TIMEOUT_SEC

logger = logging.getLogger(__name__)


class OpenAIChatError(Exception):
    """OpenAI request failed or returned an empty response."""


async def chat(system: str, user: str) -> str:
    if not OPENAI_API_KEY:
        raise OpenAIChatError("missing_api_key")

    url = f"{OPENAI_BASE_URL.rstrip('/')}/chat/completions"
    payload = {
        "model": OPENAI_MODEL,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": 0.4,
        "max_completion_tokens": 1200,
    }
    headers = {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }

    try:
        timeout = httpx.Timeout(connect=15.0, write=30.0, read=float(OPENAI_TIMEOUT_SEC), pool=15.0)
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("openai chat failed: %s", exc.__class__.__name__)
        raise OpenAIChatError(str(exc)) from exc

    choices = data.get("choices") or []
    if not choices:
        raise OpenAIChatError("empty_choices")
    message = choices[0].get("message") or {}
    content = message.get("content") or ""
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text") or ""))
        content = "".join(parts)
    content = str(content).strip()
    if not content:
        raise OpenAIChatError("empty_response")
    return content
