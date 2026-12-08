"""Streaming, standard, and web-search chat calls for the LLM assistant plugin."""
from __future__ import annotations

import json
import logging
from collections.abc import AsyncIterator

import httpx

from app.config import (
    LLM_CHAT_TEMPERATURE,
    OPENAI_API_KEY,
    OPENAI_BASE_URL,
    OPENAI_MODEL,
    OPENAI_TIMEOUT_SEC,
)

logger = logging.getLogger(__name__)


class LLMClientError(Exception):
    """LLM request failed or returned an empty response."""


def _headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {OPENAI_API_KEY}",
        "Content-Type": "application/json",
    }


def _messages(system: str, user: str, history: list[dict[str, str]] | None = None) -> list[dict[str, str]]:
    msgs: list[dict[str, str]] = [{"role": "system", "content": system}]
    for row in history or []:
        role = str(row.get("role") or "").strip()
        content = str(row.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            msgs.append({"role": role, "content": content})
    msgs.append({"role": "user", "content": user})
    return msgs


def _responses_input(system: str, user: str) -> list[dict]:
    return [
        {
            "role": "system",
            "content": [{"type": "input_text", "text": system}],
        },
        {
            "role": "user",
            "content": [{"type": "input_text", "text": user}],
        },
    ]


def _extract_delta(payload: dict) -> str:
    choices = payload.get("choices") or []
    if not choices:
        return ""
    delta = choices[0].get("delta") or {}
    content = delta.get("content")
    if content is None:
        message = choices[0].get("message") or {}
        content = message.get("content")
    if isinstance(content, list):
        parts = []
        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(str(item.get("text") or ""))
        content = "".join(parts)
    return str(content or "")


async def complete_chat(
    system: str,
    user: str,
    *,
    history: list[dict[str, str]] | None = None,
    max_tokens: int = 8000,
    temperature: float | None = None,
) -> str:
    if not OPENAI_API_KEY:
        raise LLMClientError("missing_api_key")

    url = f"{OPENAI_BASE_URL.rstrip('/')}/chat/completions"
    payload = {
        "model": OPENAI_MODEL,
        "messages": _messages(system, user, history),
        "temperature": LLM_CHAT_TEMPERATURE if temperature is None else temperature,
        "max_completion_tokens": max_tokens,
    }
    timeout = httpx.Timeout(connect=15.0, write=30.0, read=float(OPENAI_TIMEOUT_SEC), pool=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, json=payload, headers=_headers())
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("llm complete failed: %s", exc.__class__.__name__)
        raise LLMClientError(str(exc)) from exc

    choices = data.get("choices") or []
    if not choices:
        raise LLMClientError("empty_choices")
    message = choices[0].get("message") or {}
    content = _extract_delta({"choices": [{"message": message}]})
    content = content.strip()
    if not content:
        raise LLMClientError("empty_response")
    return content


def _extract_responses_text(payload: dict) -> str:
    output_text = str(payload.get("output_text") or "").strip()
    if output_text:
        return output_text

    parts: list[str] = []
    for item in payload.get("output") or []:
        if item.get("type") != "message":
            continue
        for content in item.get("content") or []:
            if content.get("type") == "output_text":
                parts.append(str(content.get("text") or ""))
    return "".join(parts).strip()


async def complete_chat_with_web_search(system: str, user: str, *, max_tokens: int = 8000) -> str:
    if not OPENAI_API_KEY:
        raise LLMClientError("missing_api_key")

    url = f"{OPENAI_BASE_URL.rstrip('/')}/responses"
    payload = {
        "model": OPENAI_MODEL,
        "input": _responses_input(system, user),
        "max_output_tokens": max_tokens,
        "tools": [{"type": "web_search"}],
        "tool_choice": "auto",
    }
    timeout = httpx.Timeout(connect=15.0, write=30.0, read=float(OPENAI_TIMEOUT_SEC), pool=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, json=payload, headers=_headers())
            resp.raise_for_status()
            data = resp.json()
    except Exception as exc:
        logger.warning("llm web search failed: %s", exc.__class__.__name__)
        raise LLMClientError(str(exc)) from exc

    content = _extract_responses_text(data)
    if not content:
        raise LLMClientError("empty_response")
    return content


async def stream_chat(
    system: str,
    user: str,
    *,
    history: list[dict[str, str]] | None = None,
    max_tokens: int = 8000,
    temperature: float | None = None,
) -> AsyncIterator[str]:
    if not OPENAI_API_KEY:
        raise LLMClientError("missing_api_key")

    url = f"{OPENAI_BASE_URL.rstrip('/')}/chat/completions"
    payload = {
        "model": OPENAI_MODEL,
        "messages": _messages(system, user, history),
        "temperature": LLM_CHAT_TEMPERATURE if temperature is None else temperature,
        "max_completion_tokens": max_tokens,
        "stream": True,
    }
    timeout = httpx.Timeout(connect=15.0, write=30.0, read=float(OPENAI_TIMEOUT_SEC), pool=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            async with client.stream("POST", url, json=payload, headers=_headers()) as resp:
                resp.raise_for_status()
                async for line in resp.aiter_lines():
                    if not line or not line.startswith("data:"):
                        continue
                    raw = line[5:].strip()
                    if not raw or raw == "[DONE]":
                        if raw == "[DONE]":
                            break
                        continue
                    try:
                        chunk = json.loads(raw)
                    except json.JSONDecodeError:
                        continue
                    piece = _extract_delta(chunk)
                    if piece:
                        yield piece
    except LLMClientError:
        raise
    except Exception as exc:
        logger.warning("llm stream failed: %s", exc.__class__.__name__)
        raise LLMClientError(str(exc)) from exc
