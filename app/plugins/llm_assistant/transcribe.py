"""Download Telegram voice messages and transcribe via OpenAI Whisper."""
from __future__ import annotations

import logging
import os

import httpx
from telegram import Bot, Voice

from app.config import OPENAI_API_KEY, OPENAI_BASE_URL, OPENAI_TIMEOUT_SEC

logger = logging.getLogger(__name__)

WHISPER_MODEL = os.getenv("OPENAI_WHISPER_MODEL", "whisper-1")


class TranscriptionError(Exception):
    """Voice download or transcription failed."""


async def download_voice_bytes(bot: Bot, voice: Voice) -> bytes:
    if not voice or not voice.file_id:
        raise TranscriptionError("missing_voice")
    try:
        tg_file = await bot.get_file(voice.file_id)
        data = await tg_file.download_as_bytearray()
    except Exception as exc:
        logger.warning("voice download failed: %s", exc.__class__.__name__)
        raise TranscriptionError("download_failed") from exc
    if not data:
        raise TranscriptionError("empty_audio")
    return bytes(data)


async def transcribe_voice(audio_bytes: bytes, *, filename: str = "voice.ogg") -> str:
    if not OPENAI_API_KEY:
        raise TranscriptionError("missing_api_key")

    url = f"{OPENAI_BASE_URL.rstrip('/')}/audio/transcriptions"
    headers = {"Authorization": f"Bearer {OPENAI_API_KEY}"}
    files = {"file": (filename, audio_bytes, "audio/ogg")}
    data = {"model": WHISPER_MODEL, "language": "ru"}

    timeout = httpx.Timeout(connect=15.0, write=60.0, read=float(OPENAI_TIMEOUT_SEC), pool=15.0)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.post(url, headers=headers, files=files, data=data)
            resp.raise_for_status()
            payload = resp.json()
    except Exception as exc:
        logger.warning("whisper transcription failed: %s", exc.__class__.__name__)
        raise TranscriptionError("api_failed") from exc

    text = str(payload.get("text") or "").strip()
    if not text:
        raise TranscriptionError("empty_transcript")
    return text
