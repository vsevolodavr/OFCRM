"""Telegram Aggregator media storage helpers."""
from __future__ import annotations

import os
from pathlib import Path
from uuid import uuid4


VIDEO_MAX_BYTES = int(os.getenv("TGAGG_VIDEO_MAX_BYTES", str(10 * 1024 * 1024)) or str(10 * 1024 * 1024))


def media_root() -> Path:
    root = Path(os.getenv("TGAGG_MEDIA_DIR", Path.cwd() / "storage" / "telegram_aggregator" / "media"))
    root.mkdir(parents=True, exist_ok=True)
    return root


def safe_part(value: str) -> str:
    return "".join(ch for ch in str(value or "") if ch.isalnum() or ch in ("_", "-", ".")).strip("._") or "item"


def build_media_path(account_id: str, peer_id: str, message_id: int, ext: str = "") -> Path:
    suffix = ext if ext.startswith(".") else f".{ext}" if ext else ""
    name = f"{int(message_id)}_{uuid4().hex[:10]}{suffix}"
    folder = media_root() / safe_part(account_id) / safe_part(peer_id)
    folder.mkdir(parents=True, exist_ok=True)
    return folder / name


def media_url(path: Path) -> str:
    rel = path.resolve().relative_to(media_root().resolve()).as_posix()
    return f"/telegram-aggregator/media/{rel}"
