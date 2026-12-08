"""Compress read-only snapshots for LLM context size limits."""
from __future__ import annotations

import json
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Any
from uuid import UUID

from app.config import (
    LLM_SNAPSHOT_LIST_KEEP_HEAD,
    LLM_SNAPSHOT_LIST_KEEP_TAIL,
    LLM_SNAPSHOT_MAX_BYTES,
    LLM_SNAPSHOT_MAX_LIST_ITEMS,
)

MAX_JSON_BYTES = max(8192, int(LLM_SNAPSHOT_MAX_BYTES or (256 * 1024)))
MAX_LIST_ITEMS = max(10, int(LLM_SNAPSHOT_MAX_LIST_ITEMS or 80))
KEEP_HEAD = max(3, int(LLM_SNAPSHOT_LIST_KEEP_HEAD or 25))
KEEP_TAIL = max(3, int(LLM_SNAPSHOT_LIST_KEEP_TAIL or 25))

_STRIP_KEYS = frozenset({
    "photo_url",
    "screen_token",
    "init_data",
    "initData",
    "proof",
    "base64",
    "telegram_id",
    "operator_tg_id",
    "tg_id",
    "username",
    "cache",
    "meta",
    "phases",
})

_THINKING_RE = re.compile(r"<\s*think\s*>[\s\S]*?<\s*/\s*think\s*>", re.IGNORECASE)


def _strip_thinking(text: str) -> str:
    return _THINKING_RE.sub("", text or "").strip()


def _trim_list(items: list[Any]) -> list[Any]:
    if len(items) <= MAX_LIST_ITEMS:
        return items
    head = items[:KEEP_HEAD]
    tail = items[-KEEP_TAIL:]
    omitted = len(items) - KEEP_HEAD - KEEP_TAIL
    return [*head, {"_truncated": omitted}, *tail]


def _json_bytes(value: Any) -> int:
    return len(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))


def _normalize_scalar(value: Any) -> Any:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    return value


def _walk(value: Any) -> Any:
    if isinstance(value, dict):
        out = {}
        for key, item in value.items():
            if key in _STRIP_KEYS:
                continue
            out[key] = _walk(item)
        return out
    if isinstance(value, list):
        return [_walk(item) for item in _trim_list(value)]
    if isinstance(value, tuple):
        return [_walk(item) for item in _trim_list(list(value))]
    return _normalize_scalar(value)


def _summary_value(value: Any, depth: int = 0) -> Any:
    value = _normalize_scalar(value)
    if isinstance(value, (str, int, float, bool)) or value is None:
        return value
    if isinstance(value, list):
        sample = [_summary_value(item, depth + 1) for item in value[:2]]
        return {"count": len(value), "sample": sample}
    if isinstance(value, dict):
        out = {}
        scalar_keys = (
            "name",
            "title",
            "role",
            "status",
            "amount",
            "total",
            "goal_amount",
            "fact_amount",
            "month_total",
            "display_amount",
            "progress_pct",
            "fact_label",
            "label",
            "screen",
            "updated_at",
        )
        for key in scalar_keys:
            if key in value:
                out[key] = _summary_value(value.get(key), depth + 1)
        if depth < 1:
            for key, item in list(value.items())[:12]:
                if key in out:
                    continue
                if isinstance(item, (str, int, float, bool)) or item is None:
                    out[key] = _summary_value(item, depth + 1)
                elif isinstance(item, list):
                    out[key] = {"count": len(item), "sample": [_summary_value(x, depth + 1) for x in item[:2]]}
                elif isinstance(item, dict) and depth == 0:
                    out[key] = _summary_value(item, depth + 1)
        return out
    return str(value)


def compress_snapshot(snapshot: dict[str, Any]) -> dict[str, Any]:
    data = _walk(dict(snapshot or {}))
    if _json_bytes(data) <= MAX_JSON_BYTES:
        return data

    compact = dict(data)
    for heavy in ("income", "analytics", "salary", "dashboard", "stats"):
        block = compact.get(heavy)
        if not isinstance(block, dict):
            continue
        trimmed = dict(block)
        for list_key in ("entries", "operators", "models", "items", "daily", "teams"):
            if isinstance(trimmed.get(list_key), list):
                trimmed[list_key] = _trim_list(trimmed[list_key])[:KEEP_HEAD]
        compact[heavy] = trimmed
        if _json_bytes(compact) <= MAX_JSON_BYTES:
            return compact

    summarized = {
        "role": compact.get("role"),
        "visible_team_ids": compact.get("visible_team_ids"),
        "agency_goal": compact.get("agency_goal"),
        "teams": _summary_value(compact.get("teams")),
        "stats": _summary_value(compact.get("stats")),
        "analytics": _summary_value(compact.get("analytics")),
        "salary": _summary_value(compact.get("salary")),
        "income": _summary_value(compact.get("income")),
        "_note": "context trimmed for size",
    }
    if _json_bytes(summarized) <= MAX_JSON_BYTES:
        return summarized
    return {
        "role": compact.get("role"),
        "visible_team_ids": list(compact.get("visible_team_ids") or [])[:5],
        "agency_goal": _summary_value(compact.get("agency_goal")),
        "teams": _summary_value(compact.get("teams")),
        "_note": "minimal context",
    }


def snapshot_to_json(snapshot: dict[str, Any]) -> str:
    return json.dumps(compress_snapshot(snapshot), ensure_ascii=False, separators=(",", ":"))


def clean_model_reply(text: str) -> str:
    return _strip_thinking(text or "").strip()
